import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useSession } from '../app/session.ts';
import { onMove, type MoveSignal } from '../features/folders/move-signal.ts';
import type { PathMove } from '../lib/folder-moves.ts';
import {
  noteMovesOf,
  withNoteMoves,
  type NoteMoves,
} from '../lib/note-moves.ts';
import { useFiles } from './files-context.ts';
import {
  addFolderMove,
  folderMovesKey,
  loadFolderMoves,
} from './folder-moves-kept.ts';
import {
  keepNoteMoves,
  loadNoteMoves,
  noteMovesKey,
} from './note-moves-kept.ts';

// A part that did not load must not close the screen. The moves are kept, so
// the next start of the app sends them.
const nothing = () => ({ default: () => null });
const NoteMoveMessages = lazy(() =>
  import('./note-move-messages.tsx').then(
    (part) => ({ default: part.NoteMoveMessages }),
    nothing,
  ),
);
const FolderMarkMoves = lazy(() =>
  import('./folder-mark-move.tsx').then(
    (part) => ({ default: part.FolderMarkMoves }),
    nothing,
  ),
);

/**
 * Keeps the read-only folders right after a move.
 *
 * A note that leaves a read-only folder can take its mark to a new folder or
 * lose it, and the person learns that. The server cannot tell that a folder has
 * a new name, so the frame sends the names. Both ask the server only after such
 * a move.
 */
export function ReadOnlyMoves({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const { notes, paths } = useFiles();
  const accountId = useSession().account?.accountId ?? null;
  /** How many times this page found or added a move, of notes and of folders. */
  const [noteMoves, setNoteMoves] = useState(0);
  const [folderMoves, setFolderMoves] = useState(0);
  const listed = useRef({ notes, paths });
  useEffect(() => {
    listed.current = { notes, paths };
  }, [notes, paths]);
  useEffect(() => {
    if (accountId === null) return;
    const kept = loadFolderMoves(folderMovesKey(accountId, workspaceId));
    if (kept.moves.length + kept.marks.length > 0)
      setFolderMoves((count) => count + 1);
    if (loadNoteMoves(noteMovesKey(accountId, workspaceId)).notes.length > 0)
      setNoteMoves((count) => count + 1);
  }, [accountId, workspaceId]);
  useEffect(() => {
    if (accountId === null) return;
    const started = new WeakMap<readonly PathMove[], NoteMoves>();
    const add = (key: string, next: NoteMoves): void => {
      keepNoteMoves(key, withNoteMoves(loadNoteMoves(key), next));
      setNoteMoves((count) => count + 1);
    };
    return onMove((signal: MoveSignal) => {
      const key = noteMovesKey(accountId, signal.workspaceId);
      if (signal.kind === 'notes-start') {
        const before = listed.current;
        started.set(
          signal.moves,
          noteMovesOf(before.notes, before.paths, signal.moves),
        );
      } else if (signal.kind === 'notes-moved') {
        const next = started.get(signal.moves);
        if (next !== undefined && next.notes.length > 0) add(key, next);
      } else {
        const { folder } = signal;
        addFolderMove(folderMovesKey(accountId, signal.workspaceId), folder);
        setFolderMoves((count) => count + 1);
        if (loadNoteMoves(key).notes.length > 0)
          add(key, { notes: [], newFolders: [], folders: [folder] });
      }
    });
  }, [accountId]);
  if (accountId === null) return null;
  return (
    <Suspense>
      {noteMoves > 0 ? (
        <NoteMoveMessages
          key={workspaceId}
          accountId={accountId}
          workspaceId={workspaceId}
          added={noteMoves}
        />
      ) : null}
      {folderMoves > 0 ? (
        <FolderMarkMoves
          accountId={accountId}
          workspaceId={workspaceId}
          added={folderMoves}
        />
      ) : null}
    </Suspense>
  );
}
