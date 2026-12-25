/**
 * Tells the frame what a move changes in the folders.
 *
 * The tree, a drag, the palette and a dialog all move notes, and the frame
 * looks at the result of each one, so they tell it here and not through props.
 */
import type { PathMove } from '../../lib/folder-moves.ts';
import type { FolderMove } from '../../lib/read-only-folders.ts';

export type MoveSignal = { readonly workspaceId: string } & (
  | { readonly kind: 'notes-start'; readonly moves: readonly PathMove[] }
  | {
      readonly kind: 'folder-moved';
      readonly folder: FolderMove;
      /** The folders without a note that moved with it, or that it is. */
      readonly empty: readonly FolderMove[];
    }
);

const listeners = new Set<(signal: MoveSignal) => void>();

export function tellMove(signal: MoveSignal): void {
  for (const listener of [...listeners]) listener(signal);
}

/** Hears each move. Answers the function that stops it. */
export function onMove(listener: (signal: MoveSignal) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
