import { useEffect, useState, type ReactNode } from 'react';
import {
  FolderIcon,
  IconSlot,
  Inline,
  ListRow,
  SectionHeading,
  Stack,
} from '@tidynotebook/ui';
import { readFolderList, writeFolderList } from '../../lib/folder-lists.ts';
import { baseNameOf, folderOf } from '../../lib/note-name.ts';
import { recentFolders, withRecentFolder } from '../../lib/recent-folders.ts';
import { rowSpacerClassName, treeRowClassName } from '../../lib/tree-row.ts';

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

/** The last folders that a person moved something to, above the full tree. */
export function RecentTargets({
  recent,
  folders,
  refuses,
  selected,
  onSelect,
}: {
  readonly recent: readonly string[];
  /** Every folder of the workspace. */
  readonly folders: readonly string[];
  readonly refuses: (folder: string) => boolean;
  readonly selected: string;
  readonly onSelect: (folder: string) => void;
}): ReactNode {
  const shown = recentFolders(recent, folders, refuses);
  if (shown.length === 0) return null;
  return (
    <Stack as="section" gap={0.5} aria-labelledby="recent-targets">
      <SectionHeading id="recent-targets" label="Recent" />
      {shown.map((folder) => (
        <ListRow
          key={folder}
          as="button"
          density="tree"
          className={treeRowClassName({ open: folder === selected })}
          aria-pressed={folder === selected}
          onClick={() => onSelect(folder)}
        >
          <Inline gap={1} className="min-w-0 flex-1 text-left">
            <IconSlot className={rowSpacerClassName} aria-hidden="true" />
            <Inline gap={2} className="min-w-0 flex-1">
              <span className="inline-flex shrink-0" aria-hidden="true">
                <FolderIcon />
              </span>
              <span className="min-w-0 flex-1 truncate">
                {baseNameOf(folder)}
              </span>
              <span className="max-w-1/2 shrink-0 truncate text-secondary text-muted">
                {folderOf(folder)}
              </span>
            </Inline>
          </Inline>
        </ListRow>
      ))}
    </Stack>
  );
}
