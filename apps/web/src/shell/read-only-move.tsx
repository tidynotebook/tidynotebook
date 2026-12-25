import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { onMove, type MoveSignal } from '../features/folders/move-signal.ts';
import { isInsideFolder } from '../lib/folder-selection.ts';
import {
  folderAccepted,
  movesAccepted,
  newFoldersOf,
} from '../lib/read-only-folders.ts';
import { useFiles } from './files-context.ts';

const ReadOnlyMoveToast = lazy(async () => ({
  default: (await import('./read-only-move-toast.tsx')).ReadOnlyMoveToast,
}));
const FolderMarkMove = lazy(async () => ({
  default: (await import('./folder-mark-move.tsx')).FolderMarkMove,
}));

type NoteMove = Extract<MoveSignal, { kind: 'notes-start' }> & {
  readonly newFolders: readonly string[];
};
type MovedFolder = Extract<MoveSignal, { kind: 'folder-moved' }>;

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
  const [moved, setMoved] = useState<NoteMove | null>(null);
  const [folders, setFolders] = useState<readonly MovedFolder[]>([]);
  const pathsBefore = useRef(paths);
  useEffect(() => {
    pathsBefore.current = paths;
  }, [paths]);
  useEffect(
    () =>
      onMove((signal) => {
        if (signal.kind === 'folder-moved') {
          setFolders((waiting) => [...waiting, signal]);
          setMoved((current) =>
            current === null
              ? null
              : {
                  ...current,
                  newFolders: current.newFolders.filter(
                    (path) => !isInsideFolder(path, signal.folder.to),
                  ),
                },
          );
          return;
        }
        const newFolders = newFoldersOf(pathsBefore.current, signal.moves);
        if (newFolders.length > 0) setMoved({ ...signal, newFolders });
      }),
    [],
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
      {folders.map((signal) => (
        <FolderMarkMove
          key={`${signal.folder.from}\n${signal.folder.to}`}
          workspaceId={signal.workspaceId}
          folder={signal.folder}
          empty={signal.empty}
          accepted={
            signal.workspaceId === workspaceId &&
            folderAccepted(notes, signal.folder)
          }
          onDone={() =>
            setFolders((waiting) => waiting.filter((one) => one !== signal))
          }
        />
      ))}
    </Suspense>
  );
}
