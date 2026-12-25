import type { TreeNode } from './note-list.ts';
import { createViewSwitch } from './view-switch.ts';

/** Whether each folder of the sidebar states how many notes it holds. */
export const folderCountsShown = createViewSwitch(
  'notesapp.folder-counts',
  () => localStorage,
);

type Folder = Extract<TreeNode, { readonly kind: 'folder' }>;

/** A new tree has new nodes, so a kept count is never old. */
const counts = new WeakMap<Folder, number>();

/** The notes in a folder and in the folders below it. */
export function folderNoteCount(folder: Folder): number {
  const known = counts.get(folder);
  if (known !== undefined) return known;
  let count = 0;
  for (const node of folder.children)
    count += node.kind === 'note' ? 1 : folderNoteCount(node);
  counts.set(folder, count);
  return count;
}
