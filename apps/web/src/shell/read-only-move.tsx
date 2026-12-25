import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  onMovesStart,
  type StartedMoves,
} from '../features/folders/move-signal.ts';
import { movesAccepted, newFoldersOf } from '../lib/read-only-folders.ts';
import { useFiles } from './files-context.ts';

const ReadOnlyMoveToast = lazy(async () => ({
  default: (await import('./read-only-move-toast.tsx')).ReadOnlyMoveToast,
}));

type MoveToNewFolders = StartedMoves & {
  readonly newFolders: readonly string[];
};

/**
 * Looks at a move into a new folder, because the new folder can take the mark
 * of a read-only folder. It asks the server only after such a move, and only
 * when the server has the notes at their new paths.
 */
export function ReadOnlyMoveNotice({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const { notes, paths } = useFiles();
  const [moved, setMoved] = useState<MoveToNewFolders | null>(null);
  const pathsBefore = useRef(paths);
  useEffect(() => {
    pathsBefore.current = paths;
  }, [paths]);
  useEffect(
    () =>
      onMovesStart((started) => {
        const newFolders = newFoldersOf(pathsBefore.current, started.moves);
        if (newFolders.length > 0) setMoved({ ...started, newFolders });
      }),
    [],
  );
  if (moved === null || moved.workspaceId !== workspaceId) return null;
  return (
    <Suspense>
      <ReadOnlyMoveToast
        key={moved.moves.map(({ toPath }) => toPath).join('\n')}
        workspaceId={workspaceId}
        newFolders={moved.newFolders}
        accepted={movesAccepted(notes, moved.moves)}
        onDone={() => setMoved(null)}
      />
    </Suspense>
  );
}
