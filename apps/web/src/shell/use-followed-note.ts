import { useCallback, useLayoutEffect, useRef } from 'react';
import { ancestorFolders } from '../lib/note-list.ts';
import {
  captureSidebarAnchor,
  type SidebarScrollAnchor,
} from './sidebar-scroll-anchor.ts';
import type { OpenFoldersControl } from './use-open-folders.ts';

/** Opens the folders above each note that opens, so the tree shows its row. */
export function useFollowedNote(
  workspaceId: string,
  fileId: string | null,
  openNotePath: string | null,
  { openFolders, openFolder }: OpenFoldersControl,
) {
  const scroller = useRef<HTMLDivElement>(null);
  const followed = useRef<{
    workspaceId: string;
    path: string | null;
  } | null>(null);
  const saved = useRef<{
    readonly workspaceId: string;
    readonly fileId: string;
    readonly anchor: SidebarScrollAnchor;
  } | null>(null);
  const takeAnchor = useCallback(() => {
    const last = saved.current;
    saved.current = null;
    return last?.workspaceId === workspaceId && last.fileId === fileId
      ? last.anchor
      : null;
  }, [workspaceId, fileId]);
  useLayoutEffect(() => {
    if (
      followed.current?.workspaceId === workspaceId &&
      followed.current.path === openNotePath
    )
      return;
    followed.current = { workspaceId, path: openNotePath };
    saved.current = null;
    if (openNotePath === null || fileId === null) return;
    const closed = ancestorFolders(openNotePath).filter(
      (folder) => !openFolders.has(folder),
    );
    if (closed.length === 0) return;
    // Keep the last visible row in place when the open note still fits.
    const anchor =
      scroller.current === null ? null : captureSidebarAnchor(scroller.current);
    if (anchor !== null) saved.current = { workspaceId, fileId, anchor };
    for (const folder of closed) openFolder(folder);
  }, [workspaceId, fileId, openNotePath, openFolders, openFolder]);
  return { scroller, takeAnchor };
}
