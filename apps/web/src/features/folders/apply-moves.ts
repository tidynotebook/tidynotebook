/**
 * Running a set of path rewrites, as data.
 *
 * Move to folder, the tree drag, and a rename in the tree all reach this function, so
 * the three of them write the same thing. The rewrite itself is one operation
 * of the local store: it gives every working copy of each note the new path in
 * one transaction, so no open editor can write the move back.
 *
 * The rules that decide which notes move stay pure in `lib/folder-moves.ts`.
 * This module only runs the chosen moves and turns a failure into one sentence.
 */
import { isLocalStorageError, type LocalStore } from '@tidynotebook/sync';
import {
  moveFromPresent,
  moveProblem,
  type OwnPlace,
  type PathMove,
} from '../../lib/folder-moves.ts';
import type { NameInUse } from '../../lib/note-list.ts';
import { baseNameOf, displayNoteName } from '../../lib/note-name.ts';

/** The one sentence that states why a set of moves did not run. */
export function moveFailureMessage(
  moves: readonly PathMove[],
  failure: unknown,
): string {
  const first = moves[0];
  const subject =
    moves.length === 1 && first !== undefined
      ? displayNoteName(baseNameOf(first.toPath))
      : `${String(moves.length)} notes`;
  return isLocalStorageError(failure) && failure.kind === 'quota'
    ? `${subject} did not move. Free device space and try again.`
    : `${subject} did not move. Try again.`;
}

/** A note can change its path again between the read and the write. */
const attempts = 3;

/** The moves of this page, one after the other, and what each note got. */
type OwnMoves = {
  last: Promise<unknown>;
  readonly places: Map<string, OwnPlace>;
};
const movesOfStore = new WeakMap<LocalStore, OwnMoves>();

function ownMovesOf(store: LocalStore): OwnMoves {
  const held = movesOfStore.get(store);
  if (held !== undefined) return held;
  const made: OwnMoves = { last: Promise.resolve(), places: new Map() };
  movesOfStore.set(store, made);
  return made;
}

/** Remembers what a move did, for an action that started before its end. */
function remember(
  places: Map<string, OwnPlace>,
  chosen: readonly PathMove[],
  written: readonly PathMove[],
): void {
  const seen = new Map(chosen.map((move) => [move.fileId, move.from]));
  for (const { fileId, from, toPath } of written) {
    // A person who saw the present path knows each earlier change.
    const before =
      seen.get(fileId) === from ? [] : (places.get(fileId)?.before ?? []);
    places.set(fileId, { path: toPath, before: [...before, from] });
  }
}

/**
 * Gives each named note its new path, from the path that it has now.
 *
 * The moves of one page run one after the other. A person can move a note
 * again before the first move is saved, and the last action counts.
 *
 * Returns `null` when the set moved, and one sentence when it did not. Nothing
 * moves when a note of the set has another new place, or when a new path is in
 * use, so a folder rename does not leave half of its notes behind.
 */
export function applyMoves(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  moves: readonly PathMove[],
  inUse: readonly NameInUse[],
): Promise<string | null> {
  const own = ownMovesOf(store);
  const result = own.last.then(() =>
    writeMoves(store, own.places, accountId, workspaceId, moves, inUse),
  );
  own.last = result;
  return result;
}

async function writeMoves(
  store: LocalStore,
  places: Map<string, OwnPlace>,
  accountId: string,
  workspaceId: string,
  moves: readonly PathMove[],
  inUse: readonly NameInUse[],
): Promise<string | null> {
  if (moves.length === 0) return null;
  const fileIds = moves.map((move) => move.fileId);
  try {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const { files } = await store.readWorkspaceFiles(
        accountId,
        workspaceId,
        fileIds,
      );
      const paths = new Map(files.map((file) => [file.fileId, file.path]));
      const next: PathMove[] = [];
      for (const move of moves) {
        const from = paths.get(move.fileId) ?? move.from;
        const toPath = moveFromPresent(move, from, places.get(move.fileId));
        if (toPath === null)
          return `${displayNoteName(baseNameOf(move.from))} is now at ${displayNoteName(from)}, so nothing changed.`;
        if (toPath !== from) next.push({ fileId: move.fileId, from, toPath });
      }
      if (next.length === 0) return null;
      const problem = moveProblem(next, inUse);
      if (problem !== null) return problem;
      const saved = await store.moveFiles(
        accountId,
        workspaceId,
        next.map((move) => ({ ...move, from: [move.from] })),
      );
      if (saved.length === next.length) {
        remember(places, moves, next);
        return null;
      }
    }
    return moveFailureMessage(moves, null);
  } catch (failure: unknown) {
    return moveFailureMessage(moves, failure);
  }
}
