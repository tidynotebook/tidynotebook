import { useMemo } from 'react';
import { buildNoteTree } from '../lib/note-list.ts';
import { useTreeDrag } from './tree-drag.ts';
import { useFollowedNote } from './use-followed-note.ts';
import { useNoteOrder } from './use-note-order.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

export type SidebarTree = ReturnType<typeof useSidebarTree>;

/** The note tree of the sidebar. It keeps its state while another view shows. */
export function useSidebarTree({
  workspaceId,
  fileId,
  openNotePath,
  store,
  accountId,
  files,
  folders,
}: ShellFrameModel) {
  const noteOrder = useNoteOrder();
  const { notes, emptyFolders, moveEmptyFolders } = files;
  const drag = useTreeDrag({
    store,
    accountId,
    workspaceId,
    area: files,
    complete: files.complete,
    emptyFolders,
    moveEmptyFolders,
    openFolder: folders.openFolder,
  });
  const nodes = useMemo(
    () => buildNoteTree(notes, emptyFolders, noteOrder.order),
    [notes, emptyFolders, noteOrder.order],
  );
  return {
    noteOrder,
    drag,
    nodes,
    ...useFollowedNote(workspaceId, fileId, openNotePath, folders),
  };
}
