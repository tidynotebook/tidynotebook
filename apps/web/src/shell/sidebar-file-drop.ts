import type { DragEvent, HTMLAttributes } from 'react';
import { bringsFiles, droppedInput } from '../features/import/dropped-input.ts';
import { folderOf } from '../lib/note-name.ts';
import { rowKeyOf } from '../lib/tree-navigation.ts';
import { folderRowKey, noteRowKey } from '../lib/tree-rows.ts';
import type { TreeDrag } from './tree-drag.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

/** A drop of files on the tree opens their import into the folder below them. */
export function sidebarFileDrop(
  { readOnly, files, openDialog }: ShellFrameModel,
  drag: TreeDrag,
): Pick<
  HTMLAttributes<HTMLDivElement>,
  'onDragOver' | 'onDragLeave' | 'onDrop'
> {
  if (readOnly) return {};
  const folderUnder = ({ target }: DragEvent): string => {
    const key = target instanceof Element ? rowKeyOf(target) : null;
    if (key === null) return '';
    const folder = folderRowKey('');
    if (key.startsWith(folder)) return key.slice(folder.length);
    const note = files.notes.find((note) => noteRowKey(note.fileId) === key);
    return note === undefined ? '' : folderOf(note.path);
  };
  return {
    onDragOver: (event) => {
      if (!bringsFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      drag.hover(folderUnder(event));
    },
    onDragLeave: ({ currentTarget, relatedTarget }) => {
      if (
        !(relatedTarget instanceof Node) ||
        !currentTarget.contains(relatedTarget)
      )
        drag.hover(null);
    },
    onDrop: (event) => {
      if (!bringsFiles(event)) return;
      event.preventDefault();
      drag.hover(null);
      const input = droppedInput(event);
      if (input !== null)
        openDialog({ kind: 'import', folder: folderUnder(event), input });
    },
  };
}
