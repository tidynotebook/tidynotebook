import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import {
  listReadOnlyFolders,
  removeReadOnlyFolder,
} from '@tidynotebook/api-client';
import { useLocalStore } from '../app/store.ts';
import type { MoveSignal } from '../features/folders/move-signal.ts';
import { settingsAnswer } from '../lib/member-settings.ts';
import { baseNameOf, displayNoteName } from '../lib/note-name.ts';
import {
  noNoteMoves,
  noteMoveNotices,
  noteMovesOf,
  withNoteMoves,
  withoutNotes,
  type NoteMove,
  type NoteMoveNotice,
} from '../lib/note-moves.ts';
import { useFiles, type FilesValue } from './files-context.ts';
import { noteMovesKey } from './note-moves-key.ts';
import { keepNoteMoves, loadNoteMoves } from './note-moves-kept.ts';

const noticeMs = 8000;
const retryMs = 30_000;
const answerLimitMs = 20_000;

/**
 * Keeps a finished move that can need a message, with the lists from before it.
 * Answers whether there is one.
 */
export function keepMove(
  accountId: string,
  signal: MoveSignal,
  before: Pick<FilesValue, 'notes' | 'paths'> | undefined,
): boolean {
  const key = noteMovesKey(accountId, signal.workspaceId);
  const kept = loadNoteMoves(key);
  const next =
    signal.kind === 'folder-moved'
      ? { ...noNoteMoves, folders: [signal.folder] }
      : before === undefined
        ? noNoteMoves
        : noteMovesOf(before.notes, before.paths, signal.moves);
  if (kept.notes.length + next.notes.length === 0) return false;
  keepNoteMoves(key, withNoteMoves(kept, next));
  return true;
}

/** `kept` for a mark that a person set in the meantime, which stays. */
type Undone = 'removed' | 'kept' | 'failed';

/** Removes the mark that the server copied to a folder. */
async function removeCopiedMark(
  workspaceId: string,
  folder: string,
): Promise<Undone> {
  const path = { workspaceId };
  const { data } = await listReadOnlyFolders({ path });
  if (data === undefined) return 'failed';
  const mark = data.folders.find((one) => one.path === folder);
  if (mark === undefined) return 'removed';
  if (mark.movedFrom === null) return 'kept';
  const removed = await removeReadOnlyFolder({
    path,
    query: { path: folder },
  });
  return removed.data === undefined ? 'failed' : 'removed';
}

/** Says that a new folder took the mark of a read-only folder. */
function CopiedMarkToast({
  workspaceId,
  folder,
  onDone,
}: {
  readonly workspaceId: string;
  readonly folder: string;
  readonly onDone: () => void;
}): ReactNode {
  const [undone, setUndone] = useState<Undone | null>(null);
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (held || busy) return;
    const timer = window.setTimeout(() => done.current(), noticeMs);
    return () => window.clearTimeout(timer);
  }, [held, busy, undone]);

  const undo = async (): Promise<void> => {
    setBusy(true);
    const answer = await removeCopiedMark(workspaceId, folder).catch(
      (): Undone => 'failed',
    );
    setBusy(false);
    if (answer === 'removed') onDone();
    else setUndone(answer);
  };
  const name = baseNameOf(folder);
  return (
    <Toast
      message={
        undone === null
          ? `The new folder ${name} is read-only for AI apps too.`
          : undone === 'kept'
            ? `A person made the folder ${name} read-only for AI apps, so it stays read-only.`
            : `The folder ${name} is still read-only for AI apps. Try again.`
      }
      onDismiss={onDone}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      onPointerEnter={(event) => setHeld(event.pointerType !== 'touch')}
      onPointerLeave={() => setHeld(false)}
    >
      <Button
        variant="secondary"
        size="compact"
        disabled={busy}
        onClick={() => (undone === 'kept' ? onDone() : void undo())}
      >
        {undone === 'kept' ? 'Done' : 'Undo'}
      </Button>
    </Toast>
  );
}

/** What a person reads when notes left a read-only folder. */
function openedText(notes: readonly NoteMove[]): string {
  const [first] = notes;
  return notes.length === 1 && first !== undefined
    ? `AI apps can change ${displayNoteName(baseNameOf(first.to))} now. It is not in a read-only folder any more.`
    : `AI apps can change ${String(notes.length)} notes now. They are not in a read-only folder any more.`;
}

/** Shows what notes that left a read-only folder permit to apps now. */
export function NoteMoveMessages({
  accountId,
  workspaceId,
  added,
}: {
  readonly accountId: string;
  readonly workspaceId: string;
  /** Grows with each move. */
  readonly added: number;
}): ReactNode {
  const { store } = useLocalStore();
  const { notes } = useFiles();
  const [notices, setNotices] = useState<readonly NoteMoveNotice[]>([]);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (store === null) return;
    const key = noteMovesKey(accountId, workspaceId);
    if (loadNoteMoves(key).notes.length === 0) return;
    let closed = false;
    let timer: number | undefined;
    const again = (): void => setTries((count) => count + 1);
    async function look(opened: NonNullable<typeof store>): Promise<void> {
      const waiting = new Set(
        (await opened.pending(accountId, workspaceId)).flatMap(({ input }) =>
          input.revisions.map(({ fileId }) => fileId),
        ),
      );
      const isSent = (note: NoteMove) => !waiting.has(note.fileId);
      if (closed || !loadNoteMoves(key).notes.some(isSent)) return;
      const answer = settingsAnswer(
        await listReadOnlyFolders({
          path: { workspaceId },
          signal: AbortSignal.timeout(answerLimitMs),
        }),
        ({ folders }) => folders,
      );
      if (closed) return;
      const isFinal =
        answer.kind === 'stored' ||
        answer.status === 403 ||
        answer.status === 404;
      if (!isFinal) {
        timer = window.setTimeout(again, retryMs);
        return;
      }
      const kept = loadNoteMoves(key);
      const sent = kept.notes.filter(isSent);
      keepNoteMoves(
        key,
        withoutNotes(kept, new Set(sent.map(({ fileId }) => fileId))),
      );
      if (answer.kind === 'stored') {
        const found = noteMoveNotices(answer.settings, {
          ...kept,
          notes: sent,
        });
        setNotices((current) => [...current, ...found]);
      }
    }
    void look(store).catch(() => {
      if (!closed) timer = window.setTimeout(again, retryMs);
    });
    window.addEventListener('online', again);
    return () => {
      closed = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', again);
    };
  }, [store, accountId, workspaceId, added, notes, tries]);

  const [first] = notices;
  if (first === undefined) return null;
  const next = (): void => setNotices((current) => current.slice(1));
  return first.kind === 'copied' ? (
    <CopiedMarkToast
      key={first.folder}
      workspaceId={workspaceId}
      folder={first.folder}
      onDone={next}
    />
  ) : (
    <Toast message={openedText(first.notes)} onDismiss={next} />
  );
}
