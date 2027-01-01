import { useMemo, useState } from 'react';
import { buildNoteTree, showsSameInTree } from '../lib/note-list.ts';
import { useSameItems } from './use-same-items.ts';
import { useTreeDrag } from './tree-drag.ts';
import { useFollowedNote } from './use-followed-note.ts';
import type { OpenFoldersControl } from './use-open-folders.ts';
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
}: Pick<
  ShellFrameModel,
  'workspaceId' | 'fileId' | 'openNotePath' | 'store' | 'accountId' | 'files'
> & {
  readonly folders: OpenFoldersControl;
}) {
  const noteOrder = useNoteOrder();
  const { emptyFolders, moveEmptyFolders } = files;
  const notes = useSameItems(files.notes, showsSameInTree(noteOrder.order));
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
  const [heldFolder, holdFolder] = useState<string | null>(null);
  const nodes = useMemo(
    () =>
      buildNoteTree(
        notes,
        heldFolder === null ? emptyFolders : [...emptyFolders, heldFolder],
        noteOrder.order,
      ),
    [notes, emptyFolders, heldFolder, noteOrder.order],
  );
  return {
    noteOrder,
    drag,
    nodes,
    holdFolder,
    ...useFollowedNote(workspaceId, fileId, openNotePath, folders),
  };
}
