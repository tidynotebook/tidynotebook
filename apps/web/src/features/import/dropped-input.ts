import type { DragEvent } from 'react';
import type { ImportInput } from './sources.ts';

/** Whether a drag brings files from outside of the application. */
export function bringsFiles(event: DragEvent): boolean {
  return event.dataTransfer.types.includes('Files');
}

/**
 * The files and the folders of a drop.
 *
 * It runs during the event, because the browser clears the transfer after it.
 */
export function droppedInput({ dataTransfer }: DragEvent): ImportInput | null {
  const files: File[] = [];
  const folders: FileSystemDirectoryEntry[] = [];
  const isFolder = (
    entry: FileSystemEntry | null,
  ): entry is FileSystemDirectoryEntry => entry?.isDirectory === true;
  for (const item of dataTransfer.items) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry();
    if (isFolder(entry)) folders.push(entry);
    else {
      const file = item.getAsFile();
      if (file !== null) files.push(file);
    }
  }
  return files.length + folders.length === 0 ? null : { files, folders };
}
