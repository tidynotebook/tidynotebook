/**
 * Tells the frame that notes start to move.
 *
 * The tree, a drag, the palette and a dialog all move notes, and the frame
 * looks at the result of each one, so they tell it here and not through props.
 */
import type { PathMove } from '../../lib/folder-moves.ts';

export type StartedMoves = {
  readonly workspaceId: string;
  readonly moves: readonly PathMove[];
};

const listeners = new Set<(started: StartedMoves) => void>();

export function tellMovesStart(started: StartedMoves): void {
  for (const listener of [...listeners]) listener(started);
}

/** Hears each move. Answers the function that stops it. */
export function onMovesStart(
  listener: (started: StartedMoves) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
