import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useSession } from '../app/session.ts';
import { onFolderMoved } from '../features/folders/move-signal.ts';
import {
  appAccessKey,
  loadAppAccess,
  onAppAccess,
} from '../lib/app-access-kept.ts';
import {
  addFolderMove,
  folderMovesKey,
  loadFolderMoves,
} from './folder-moves-kept.ts';

// A part that did not load must not close the screen. The moves are kept, so
// the next start of the app sends them.
const nothing = () => ({ default: () => null });
const AppAccessMessages = lazy(() =>
  import('./app-access-messages.tsx').then(
    (part) => ({ default: part.AppAccessMessages }),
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
 * A file that leaves a read-only folder can take its mark to a new folder or
 * lose it. The answer of the server says so, and the person learns it. The
 * server cannot tell that a folder has a new name, so the frame sends the names.
 */
export function ReadOnlyMoves({
  workspaceId,
}: {
  readonly workspaceId: string;
}): ReactNode {
  const accountId = useSession().account?.accountId ?? null;
  /** How many times this page found or got news, and moves of folders. */
  const [news, setNews] = useState(0);
  const [folderMoves, setFolderMoves] = useState(0);
  useEffect(() => {
    if (accountId === null) return;
    const kept = loadFolderMoves(folderMovesKey(accountId, workspaceId));
    if (kept.moves.length + kept.marks.length > 0)
      setFolderMoves((count) => count + 1);
    const key = appAccessKey(accountId, workspaceId);
    const look = (): void => {
      const { opened, markedFolders } = loadAppAccess(key);
      const found = opened.length + markedFolders.length > 0;
      setNews((count) => (found || count > 0 ? count + 1 : 0));
    };
    look();
    return onAppAccess(key, look);
  }, [accountId, workspaceId]);
  useEffect(() => {
    if (accountId === null) return;
    return onFolderMoved((moved) => {
      addFolderMove(folderMovesKey(accountId, moved.workspaceId), moved.folder);
      setFolderMoves((count) => count + 1);
    });
  }, [accountId]);
  if (accountId === null) return null;
  return (
    <Suspense>
      {news > 0 ? (
        <AppAccessMessages
          key={workspaceId}
          accountId={accountId}
          workspaceId={workspaceId}
          added={news}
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
