/**
 * Tells the frame that the person gave a folder another path.
 *
 * The tree, a drag, the palette and a dialog all move folders, and the frame
 * takes the mark of each one along, so they tell it here and not through props.
 */
import type { FolderMove } from '../../lib/read-only-folders.ts';

export type FolderMoved = {
  readonly workspaceId: string;
  readonly folder: FolderMove;
};

const listeners = new Set<(moved: FolderMoved) => void>();

export function tellFolderMoved(moved: FolderMoved): void {
  for (const listener of [...listeners]) listener(moved);
}

/** Hears each move of a folder. Answers the function that stops it. */
export function onFolderMoved(
  listener: (moved: FolderMoved) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
