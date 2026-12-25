import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { onMove, type MoveSignal } from '../features/folders/move-signal.ts';
import { movesAccepted, newFoldersOf } from '../lib/read-only-folders.ts';
import { useFiles } from './files-context.ts';

const ReadOnlyMoveToast = lazy(async () => ({
  default: (await import('./read-only-move-toast.tsx')).ReadOnlyMoveToast,
}));
const EmptyFolderMove = lazy(async () => ({
  default: (await import('./empty-folder-move.tsx')).EmptyFolderMove,
}));

type NoteMove = Extract<MoveSignal, { kind: 'notes-start' }> & {
  readonly newFolders: readonly string[];
};
type FolderMoves = Extract<MoveSignal, { kind: 'empty-folders' }>;

/**
 * Keeps the read-only folders right after a move.
 *
 * A new folder can take the mark of a read-only folder, and the person learns
 * that. A folder without a note cannot tell the server its new name, so the
 * frame sends it. Both ask the server only after such a move.
 */
export function ReadOnlyMoves({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const { notes, paths } = useFiles();
  const [moved, setMoved] = useState<NoteMove | null>(null);
  const [folderMoves, setFolderMoves] = useState<readonly FolderMoves[]>([]);
  const pathsBefore = useRef(paths);
  useEffect(() => {
    pathsBefore.current = paths;
  }, [paths]);
  useEffect(
    () =>
      onMove((signal) => {
        if (signal.kind === 'empty-folders') {
          setFolderMoves((waiting) => [...waiting, signal]);
          return;
        }
        const newFolders = newFoldersOf(pathsBefore.current, signal.moves);
        if (newFolders.length > 0) setMoved({ ...signal, newFolders });
      }),
    [],
  );
  const folderMove = folderMoves[0];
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
      {folderMove === undefined ? null : (
        <EmptyFolderMove
          key={folderMove.folders.map(({ to }) => to).join('\n')}
          workspaceId={folderMove.workspaceId}
          folders={folderMove.folders}
          onDone={() =>
            setFolderMoves((waiting) =>
              waiting.filter((one) => one !== folderMove),
            )
          }
        />
      )}
    </Suspense>
  );
}
