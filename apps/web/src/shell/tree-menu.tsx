import type { ReactNode } from 'react';
import { AnchoredMenu, type MenuItem } from '@tidynotebook/ui';
import {
  MoveItemsDialog,
  NewFolderDialog,
  ReadOnlyFolderDialog,
} from '../features/folders/folders.tsx';
import { ExportFolderDialog } from '../features/export/export-folder-dialog-entry.tsx';
import { PublishDialog } from '../features/publishing/publish-dialog-entry.tsx';
import {
  favouriteOf,
  treeActionAllowed,
  treeMenu,
  type TreeAction,
} from '../lib/tree-actions.ts';
import { actionIcon } from './action-icons.tsx';
import { useFavourites } from './favourites-context.ts';
import type { NoteTreeModel } from './use-note-tree.ts';

/** Loads the screen of an action while the pointer rests on its row. */
function preload(action: TreeAction): void {
  if (action === 'move') void MoveItemsDialog.preload();
  if (action === 'new-folder') void NewFolderDialog.preload();
  if (action === 'publish') void PublishDialog.preload();
  if (action === 'app-access') void ReadOnlyFolderDialog.preload();
  if (action === 'export-folder') void ExportFolderDialog.preload();
  if (action === 'history')
    void import('../features/history/history.tsx').catch(() => {});
}

/** The one menu of the tree, for the row or the selection that opened it. */
export function TreeMenu({
  tree,
}: {
  readonly tree: NoteTreeModel;
}): ReactNode {
  const { menu, access } = tree;
  const { holds } = useFavourites();
  if (menu === null) return null;
  const targets = tree.targetsOf(menu.keys);
  const { label, rows, pinned } = treeMenu(
    targets,
    holds(targets.map(favouriteOf)),
  );
  return (
    <AnchoredMenu
      label={label}
      anchor={menu.anchor}
      keyboard={menu.keyboard}
      align="start"
      items={rows
        .filter((row) => treeActionAllowed(row.id, access))
        .map((row): MenuItem => ({
          ...row,
          icon: actionIcon(row.icon),
          onIntent: () => preload(row.id),
          onSelect: () => tree.run(row.id, menu.keys),
        }))}
      pinned={pinned
        .filter((row) => treeActionAllowed(row.id, access))
        .map((row): MenuItem => ({
          id: row.id,
          label: row.label,
          icon: actionIcon(row.icon),
          danger: true,
          onSelect: () => tree.run(row.id, menu.keys),
        }))}
      onClose={tree.closeMenu}
    />
  );
}
