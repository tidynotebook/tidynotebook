import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Toast } from '@tidynotebook/ui';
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
  >;
  readonly dialog: ReactNode;
} {
  const [open, setOpen] = useState(false);
  const [isExporting, setExporting] = useState(false);
  const current = useRef(source);
  current.current = source;
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
      setExporting(false);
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
  const exportHtml = useCallback((): void => {
    if (pending.current !== null) return;
    const request = new AbortController();
    pending.current = request;
    setExporting(true);
    void Promise.all([
      import('./note-copies.ts'),
      import('../export/export.ts'),
      afterPaint(),
    ])
      .then(async ([{ noteHtmlFile }, { save }]) => {
        const { file, left } = await noteHtmlFile(readNote(), request.signal);
        save(file, file.name);
        if (left !== '') notify(left);
      })
      .catch(() => {
        if (!request.signal.aborted)
          notify('Could not make the HTML file. Try again.');
      })
      .finally(() => {
        if (pending.current !== request) return;
        pending.current = null;
        setExporting(false);
      });
  }, [notify, readNote]);
  const canOpen = useMemo(() => canShare({ text: 'note' }), []);
  const printNote = usePrintNote(source, readText, path, notify);
  const actions = useMemo(
    () => ({
      share: canOpen ? () => setOpen(true) : null,
      exportHtml,
      printNote,
    }),
    [canOpen, exportHtml, printNote],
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
        {isExporting ? <Toast message="Preparing the HTML file…" /> : null}
      </>
    ),
  };
}
