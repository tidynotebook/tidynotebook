import { lazy, type ComponentType } from 'react';
import type { FolderTreePickerProps } from './folder-tree-view.tsx';

let loaded: ComponentType<FolderTreePickerProps> | undefined;

/** Gets the code of the tree, so a dialog can open with it. */
export async function loadFolderTree() {
  const module = await import('./folder-tree-view.tsx');
  loaded = module.default;
  return module;
}

const LazyTree = lazy(loadFolderTree);

/** The tree, which shows at once when its code is here. */
export const folderTree = (): ComponentType<FolderTreePickerProps> =>
  loaded ?? LazyTree;
