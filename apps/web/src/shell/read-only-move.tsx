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
import { isInsideFolder } from '../lib/folder-selection.ts';
import { movesAccepted, newFoldersOf } from '../lib/read-only-folders.ts';
import { useFiles } from './files-context.ts';
import {
  addFolderMove,
  folderMovesKey,
  loadFolderMoves,
} from './folder-moves-kept.ts';

// A part that did not load must not close the screen. The moves of folders are
// kept, so the next start of the app sends them.
const nothing = () => ({ default: () => null });
const ReadOnlyMoveToast = lazy(() =>
  import('./read-only-move-toast.tsx').then(
    (part) => ({ default: part.ReadOnlyMoveToast }),
    nothing,
  ),
);
const FolderMarkMoves = lazy(() =>
  import('./folder-mark-move.tsx').then(
    (part) => ({ default: part.FolderMarkMoves }),
    nothing,
  ),
);

type NoteMove = Extract<MoveSignal, { kind: 'notes-start' }> & {
  readonly newFolders: readonly string[];
};

/** A folder that moved as a whole keeps its mark without a question. */
function withoutMovedFolder(move: NoteMove | null, to: string) {
  const newFolders =
    move?.newFolders.filter((path) => !isInsideFolder(path, to)) ?? [];
  return move === null || newFolders.length === 0
    ? null
    : { ...move, newFolders };
}

/**
 * Keeps the read-only folders right after a move.
 *
 * A new folder takes the mark of a read-only folder that a note left, and the
 * person learns that. The server cannot tell that a folder has a new name, so
 * the frame sends the names. Both ask the server only after such a move.
 */
export function ReadOnlyMoves({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const { notes, paths } = useFiles();
  const accountId = useSession().account?.accountId ?? null;
  const [moved, setMoved] = useState<NoteMove | null>(null);
  /** How many times this page found or added a move of a folder. */
  const [added, setAdded] = useState(0);
  const pathsBefore = useRef(paths);
  useEffect(() => {
    pathsBefore.current = paths;
  }, [paths]);
  useEffect(() => {
    if (accountId === null) return;
    const kept = loadFolderMoves(folderMovesKey(accountId, workspaceId));
    if (kept.moves.length + kept.marks.length > 0)
      setAdded((count) => count + 1);
  }, [accountId, workspaceId]);
  useEffect(
    () =>
      onMove((signal) => {
        if (signal.kind === 'folder-moved') {
          if (accountId === null) return;
          addFolderMove(
            folderMovesKey(accountId, signal.workspaceId),
            signal.folder,
          );
          setAdded((count) => count + 1);
          setMoved((current) => withoutMovedFolder(current, signal.folder.to));
          return;
        }
        const newFolders = newFoldersOf(pathsBefore.current, signal.moves);
        if (newFolders.length > 0) setMoved({ ...signal, newFolders });
      }),
    [accountId],
  );
  return (
    <Suspense>
      {moved?.workspaceId === workspaceId ? (
        <ReadOnlyMoveToast
          key={moved.moves.map(({ toPath }) => toPath).join('\n')}
          workspaceId={workspaceId}
          newFolders={moved.newFolders}
          accepted={movesAccepted(notes, moved.moves)}
          onDone={() => setMoved(null)}
        />
      ) : null}
      {accountId !== null && added > 0 ? (
        <FolderMarkMoves
          accountId={accountId}
          workspaceId={workspaceId}
          added={added}
        />
      ) : null}
    </Suspense>
  );
}
