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
import {
  isLocalStorageError,
  type LocalStore,
  type LocalWorkspaceFiles,
} from '@tidynotebook/sync';
import {
  folderAfterMoves,
  folderFromPresent,
  folderGoneProblem,
  folderMoveProblem,
  folderMoves,
  isInside,
  moveFromPresent,
  moveProblem,
  type OwnPlace,
  type PathMove,
} from '../../lib/folder-moves.ts';
import { namesInUse } from '../../lib/note-list.ts';
import {
  baseNameOf,
  displayNoteName,
  folderOf,
  joinNotePath,
} from '../../lib/note-name.ts';
import type { FolderMove } from '../../lib/read-only-folders.ts';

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

/** What the person chose: new paths of notes, and new paths of folders. */
export type ChosenMoves = {
  /** The notes that move, also the ones that the list has in the folders. */
  readonly moves: readonly PathMove[];
  readonly folders: readonly FolderMove[];
  /** The folders that only this device remembers. */
  readonly emptyFolders: readonly string[];
};

/** Why a set did not move, or the folder moves that were done. */
export type MoveResult = {
  readonly problem: string | null;
  readonly folders: readonly FolderMove[];
};

/** The moves of this page, one after the other, and what each one did. */
type OwnMoves = {
  last: Promise<unknown>;
  readonly places: Map<string, OwnPlace>;
  readonly folders: FolderMove[];
};
const movesOfStore = new WeakMap<LocalStore, OwnMoves>();

function ownMovesOf(store: LocalStore): OwnMoves {
  const held = movesOfStore.get(store);
  if (held !== undefined) return held;
  const made: OwnMoves = {
    last: Promise.resolve(),
    places: new Map(),
    folders: [],
  };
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
 * Gives each chosen note and folder its new path, from the path that it has now.
 *
 * The moves of one page run one after the other. A person can move a note or a
 * folder again before the first move is saved, and the last action counts. So
 * the notes of a folder and the names in use are read when the turn comes.
 *
 * Nothing moves when a note of the set has another new place, or when a new
 * path is in use, so a folder rename does not leave half of its notes behind.
 */
export function applyMoves(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  chosen: ChosenMoves,
): Promise<MoveResult> {
  const own = ownMovesOf(store);
  const seen = own.folders.length;
  const result = own.last.then(() =>
    writeMoves(store, own, accountId, workspaceId, chosen, seen),
  );
  own.last = result;
  return result;
}

type Planned =
  | { readonly problem: string }
  | {
      readonly problem: null;
      readonly moves: readonly PathMove[];
      readonly folders: readonly FolderMove[];
    };

/** What the chosen moves do to the notes that the device holds now. */
function planNow(
  { files, heldPaths }: Pick<LocalWorkspaceFiles, 'files' | 'heldPaths'>,
  { moves, folders, emptyFolders }: ChosenMoves,
  own: OwnMoves,
  seen: number,
): Planned {
  const notes = files.filter((file) => file.kind === 'note' && !file.deleted);
  const held = new Set(notes.map((note) => note.fileId));
  const paths = new Map(files.map((file) => [file.fileId, file.path]));
  const placeOf = (folder: string): string =>
    folderAfterMoves(
      folder,
      own.folders,
      seen,
      [...emptyFolders, ...notes.map((note) => note.path)].some((path) =>
        isInside(path, folder),
      ),
    );
  const next: PathMove[] = [];
  const nextFolders: FolderMove[] = [];
  for (const chosen of folders) {
    const from = placeOf(chosen.from);
    const folder = { from, to: folderFromPresent(chosen, from, placeOf) };
    // A note that only the server list names stops the move of its folder.
    const inside = [
      ...notes,
      ...moves
        .filter(({ fileId }) => !held.has(fileId))
        .map((move) => ({ fileId: move.fileId, path: move.from })),
    ].filter(({ path }) => isInside(path, from));
    const problem =
      inside.length === 0
        ? folderGoneProblem(chosen.from, emptyFolders)
        : folderMoveProblem(folder, notes);
    if (problem !== null) return { problem };
    if (folder.to === from) continue;
    next.push(...folderMoves(inside, from, folder.to));
    nextFolders.push(folder);
  }
  for (const move of moves) {
    if (folders.some(({ from }) => isInside(move.from, from))) continue;
    const from = paths.get(move.fileId) ?? move.from;
    const folder = folderOf(move.toPath);
    const toPath = moveFromPresent(
      folder === folderOf(move.from)
        ? move
        : {
            ...move,
            toPath: joinNotePath(placeOf(folder), baseNameOf(move.toPath)),
          },
      from,
      own.places.get(move.fileId),
    );
    if (toPath === null)
      return {
        problem: `${displayNoteName(baseNameOf(move.from))} is now at ${displayNoteName(from)}, so nothing changed.`,
      };
    if (toPath !== from) next.push({ fileId: move.fileId, from, toPath });
  }
  const problem =
    next.length === 0 ? null : moveProblem(next, namesInUse(notes, heldPaths));
  return problem === null
    ? { problem, moves: next, folders: nextFolders }
    : { problem };
}

async function writeMoves(
  store: LocalStore,
  own: OwnMoves,
  accountId: string,
  workspaceId: string,
  chosen: ChosenMoves,
  seen: number,
): Promise<MoveResult> {
  const stop = (problem: string): MoveResult => ({ problem, folders: [] });
  try {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const planned = planNow(
        await store.readWorkspaceFiles(accountId, workspaceId),
        chosen,
        own,
        seen,
      );
      if (planned.problem !== null) return stop(planned.problem);
      const { moves, folders } = planned;
      const saved =
        moves.length === 0
          ? []
          : await store.moveFiles(
              accountId,
              workspaceId,
              moves.map((move) => ({ ...move, from: [move.from] })),
            );
      if (saved.length === moves.length) {
        remember(own.places, chosen.moves, moves);
        own.folders.push(...folders);
        return { problem: null, folders };
      }
    }
    return stop(moveFailureMessage(chosen.moves, null));
  } catch (failure: unknown) {
    return stop(moveFailureMessage(chosen.moves, failure));
  }
}
