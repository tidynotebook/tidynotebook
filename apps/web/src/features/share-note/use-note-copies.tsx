import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Toast } from '@tidynotebook/ui';
import { useSendWords } from '../../app/use-send-words.ts';
import { canShare } from '../../platform.ts';
import type { NoteScreenActions } from '../editor/note-actions-context.ts';
import { usePrintNote } from '../editor/use-print-note.ts';
import type { NoteCopyInput } from './note-copies.ts';
import { ShareNoteDialog } from './share-note-dialog-entry.tsx';

/** A long note keeps the page busy, so the message must show before the work. */
const afterPaint = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });

/** What gives the open note to another person: a share, a file, a print. */
export function useNoteCopies(
  source: Omit<NoteCopyInput, 'text' | 'path'> & { readonly fileId: string },
  readText: { readonly current: () => string },
  path: { readonly current: string },
  notify: (message: string) => void,
): {
  readonly actions: Pick<
    NoteScreenActions,
    'share' | 'exportHtml' | 'printNote'
  > & { readonly exportMarkdown: () => void };
  readonly dialog: ReactNode;
} {
  const [open, setOpen] = useState(false);
  const [preparing, setPreparing] = useState<'HTML' | 'Markdown' | null>(null);
  const sendWords = useSendWords(source.workspaceId);
  const current = useRef(source);
  current.current = source;
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
      setPreparing(null);
    },
    [source.fileId],
  );
  const readNote = useCallback(
    (): NoteCopyInput => ({
      ...current.current,
      text: readText.current(),
      path: path.current,
    }),
    [path, readText],
  );
  /** Makes one file at a time. `make` answers what the person must know. */
  const prepare = useCallback(
    (
      kind: 'HTML' | 'Markdown',
      make: (signal: AbortSignal) => Promise<string>,
    ): void => {
      if (pending.current !== null) return;
      const request = new AbortController();
      pending.current = request;
      setPreparing(kind);
      notify('');
      void make(request.signal)
        .catch(() => `Could not make the ${kind} file. Try again.`)
        .then((message) => {
          if (message !== '' && !request.signal.aborted) notify(message);
        })
        .finally(() => {
          if (pending.current !== request) return;
          pending.current = null;
          setPreparing(null);
        });
    },
    [notify],
  );
  const exportHtml = useCallback(
    (): void =>
      prepare('HTML', async (signal) => {
        const [{ noteHtmlFile }, { save }] = await Promise.all([
          import('./note-copies.ts'),
          import('../export/export.ts'),
          afterPaint(),
        ]);
        const { file, left } = await noteHtmlFile(readNote(), signal);
        save(file, file.name);
        return left;
      }),
    [prepare, readNote],
  );
  const { workspaceId, fileId } = source;
  const exportMarkdown = useCallback(
    (): void =>
      prepare('Markdown', async () => {
        const { downloadNote, transferFailureMessage } =
          await import('../export/export.ts');
        const unsent = await sendWords([fileId]);
        if (unsent !== null) return unsent.message;
        return downloadNote(workspaceId, fileId).then(
          () => '',
          transferFailureMessage,
        );
      }),
    [prepare, sendWords, workspaceId, fileId],
  );
  const canOpen = useMemo(() => canShare({ text: 'note' }), []);
  const printNote = usePrintNote(source, readText, path, notify);
  const actions = useMemo(
    () => ({
      share: canOpen ? () => setOpen(true) : null,
      exportHtml,
      exportMarkdown,
      printNote,
    }),
    [canOpen, exportHtml, exportMarkdown, printNote],
  );
  return {
    actions,
    dialog: (
      <>
        {canOpen ? (
          <ShareNoteDialog
            open={open}
            onClose={() => setOpen(false)}
            readNote={readNote}
          />
        ) : null}
        {preparing === null ? null : (
          <Toast message={`Preparing the ${preparing} file…`} />
        )}
      </>
    ),
  };
}
