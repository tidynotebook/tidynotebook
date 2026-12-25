import { useEffect, useState } from 'react';
import { readFolderList, writeFolderList } from '../../lib/folder-lists.ts';
import { withRecentFolder } from '../../lib/recent-folders.ts';

const list = 'recent-folders';

/** The last targets, read when the dialog opens so its rows do not jump. */
export function useRecentTargets(
  open: boolean,
  accountId: string,
  workspaceId: string,
) {
  const [recent, setRecent] = useState<readonly string[]>([]);
  useEffect(() => {
    if (open) setRecent(readFolderList(list, accountId, workspaceId));
  }, [open, accountId, workspaceId]);
  const add = (folder: string): void => {
    const kept = readFolderList(list, accountId, workspaceId);
    writeFolderList(
      list,
      accountId,
      workspaceId,
      withRecentFolder(kept, folder),
    );
  };
  return { recent, add };
}
