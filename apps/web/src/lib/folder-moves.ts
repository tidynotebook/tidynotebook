/**
 * Folder moves as data.
 *
 * A folder is not a stored object: it exists because notes carry a path
 * with a separator in it. Every folder action is therefore a rewrite of
 * note paths through the same rename path a person uses in the note name,
 * so a move, a rename, and a hand typed name follow one rule and produce
 * one history. Nothing is written until every new path is free.
 *
 * This module stays pure so the rules can be tested without a browser and
 * without a built storage package. `folders.tsx` performs the writes.
 */
import type { NameInUse, NoteSummary } from './note-list.ts';
import type { FolderMove } from './read-only-folders.ts';
import {
  baseNameOf,
  displayNoteName,
  folderOf,
  joinNotePath,
  noteNameProblem,
  rewriteFolder,
} from './note-name.ts';

/**
 * The notes of the area, and every name that a moved note must avoid.
 *
 * `notes` says which notes a folder holds. `namesInUse` adds the paths that
 * the server holds or may hold besides, so a move never takes a name that an
 * unsent or a parked save left on the server. The files frame is one
 * (`FilesValue`).
 */
export type MoveArea = {
  readonly notes: readonly NoteSummary[];
  readonly namesInUse: readonly NameInUse[];
};

/** One note that moves, with the path it moves to. */
export type PathMove = {
  readonly fileId: string;
  /** The path that the person saw when they chose the new one. */
  readonly from: string;
  readonly toPath: string;
};

/** The path that this device gave a note, and the paths that it had before. */
export type OwnPlace = {
  readonly path: string;
  readonly before: readonly string[];
};

/**
 * The path that a planned move gives a note that is at `present` now.
 *
 * Another device, an app or an earlier move can change the path after the plan.
 * A rename changes only the name and a move changes only the folder, so the
 * other change stays. Answers `null` when both changed the same part. The last
 * action of one person counts, so a part that `own` changed is no conflict.
 */
export function moveFromPresent(
  { from, toPath }: PathMove,
  present: string,
  own?: OwnPlace,
): string | null {
  const [folder, name] = [folderOf, baseNameOf].map((part) => {
    const now = part(present);
    const to = part(toPath);
    if (to === part(from)) return now;
    const free =
      now === part(from) ||
      now === to ||
      (own !== undefined &&
        now === part(own.path) &&
        own.before.some((path) => part(path) === part(from)));
    return free ? to : null;
  });
  return folder == null || name == null ? null : joinNotePath(folder, name);
}

/** The path of a folder after the person moved `from` to `to`. */
export function followFolder(
  folder: string,
  { from, to }: { readonly from: string; readonly to: string },
): string {
  return folder === from ? to : (rewriteFolder(folder, from, to) ?? folder);
}

/**
 * Where a folder is now that the person saw at `folder`.
 *
 * `moved` holds the folder moves of this person in their order, and the first
 * `seen` of them ended before the person acted. The list on the screen can be
 * behind them, so they count only when nothing is at `folder` now.
 */
export function folderAfterMoves(
  folder: string,
  moved: readonly FolderMove[],
  seen: number,
  isThere: boolean,
): string {
  const last = isThere
    ? -1
    : moved.slice(0, seen).findLastIndex(({ from }) => isInside(folder, from));
  return moved.slice(last === -1 ? seen : last).reduce(followFolder, folder);
}

/**
 * The path that a folder action gives a folder that is at `present` now. As
 * for a note, a rename changes only the name and a move only the parent.
 * `placeOf` gives the present path of the folder that the person chose.
 */
export function folderFromPresent(
  { from, to }: FolderMove,
  present: string,
  placeOf: (folder: string) => string,
): string {
  return joinNotePath(
    folderOf(to) === folderOf(from) ? folderOf(present) : placeOf(folderOf(to)),
    folderName(folderName(to) === folderName(from) ? present : to),
  );
}

/** States why a folder cannot take a path, or `null` when it can. */
export function folderMoveProblem(
  { from, to }: FolderMove,
  notes: readonly { readonly path: string }[],
): string | null {
  if (to !== from && isInside(to, from)) return intoItself;
  if (to.toLowerCase() === from.toLowerCase()) return null;
  return notes.some(
    ({ path }) =>
      !isInside(path, from) && isInside(path.toLowerCase(), to.toLowerCase()),
  )
    ? folderTaken(folderName(to))
    : null;
}

/**
 * States that a folder left its place, or `null` while this device holds it. A
 * folder is a part of the paths of its notes, or a folder that this device
 * remembers, so without both of them there is nothing to move.
 */
export function folderGoneProblem(
  folder: string,
  known: readonly string[],
): string | null {
  return known.some((path) => isInside(path, folder))
    ? null
    : `The folder ${folderName(folder)} is not there now, so nothing changed.`;
}

/** The path of a note in the list, or `path` when the list has no such note. */
export function presentPath(
  notes: readonly NoteSummary[],
  { fileId, path }: { readonly fileId: string; readonly path: string },
): string {
  return notes.find((note) => note.fileId === fileId)?.path ?? path;
}

/**
 * States why a set of moves cannot run, or `null` when it can.
 *
 * The check runs before the first write, so a folder rename never leaves
 * half of its notes moved.
 */
export function moveProblem(
  moves: readonly PathMove[],
  inUse: readonly NameInUse[],
): string | null {
  if (moves.length === 0) return 'Nothing moves with that name.';
  // Two notes of one move that land on one path would take one name.
  const landing = new Set<string>();
  for (const move of moves) {
    const target = move.toPath.toLowerCase();
    if (landing.has(target))
      return `Two notes would be named ${displayNoteName(move.toPath)} there. Move them one at a time.`;
    landing.add(target);
  }
  const moving = new Set(moves.map((move) => move.fileId));
  const taken = new Set(
    inUse
      .filter((name) => !moving.has(name.fileId))
      .map((name) => name.path.toLowerCase()),
  );
  for (const move of moves) {
    const problem = noteNameProblem(displayNoteName(move.toPath));
    if (problem !== null) return problem;
    if (taken.has(move.toPath.toLowerCase()))
      return `A note named ${displayNoteName(move.toPath)} already exists there. Choose a different name.`;
  }
  return null;
}

/** The moves that a folder rename or a folder move implies. */
export function folderMoves(
  notes: readonly NameInUse[],
  fromFolder: string,
  toFolder: string,
): readonly PathMove[] {
  const moves: PathMove[] = [];
  for (const note of notes) {
    const toPath = rewriteFolder(note.path, fromFolder, toFolder);
    if (toPath === null || toPath === note.path) continue;
    moves.push({ fileId: note.fileId, from: note.path, toPath });
  }
  return moves;
}

/** What the pointer carries while a row of the tree is dragged. */
export type DragItem =
  | {
      readonly kind: 'note';
      readonly fileId: string;
      readonly path: string;
    }
  | {
      readonly kind: 'folder';
      readonly folder: string;
    };

/** What a drop does, once it is known to be possible. */
export type DropPlan = {
  /** The notes that change path. A folder with no note in it moves none. */
  readonly moves: readonly PathMove[];
  /** The folder rewrite a folder drop implies, or `null` for a note drop. */
  readonly folderMove: {
    readonly from: string;
    readonly to: string;
  } | null;
};

/** The outcome of a drop: a plan, nothing to do, or one stated refusal. */
export type DropOutcome = {
  /** `null` when the drop changes nothing, for example a drop in place. */
  readonly plan: DropPlan | null;
  /** The one sentence that states why the drop cannot run. */
  readonly problem: string | null;
};

/** The last segment of a folder path. */
function folderName(folder: string): string {
  return folder.split('/').at(-1) ?? folder;
}

const intoItself = 'A folder cannot move into itself. Choose another folder.';

const folderTaken = (name: string): string =>
  `A folder named ${name} already exists there. Choose a different name.`;

/** Whether `inner` is the folder `outer` itself or a path inside it. */
export function isInside(inner: string, outer: string): boolean {
  return inner === outer || inner.startsWith(`${outer}/`);
}

/**
 * States what a drop on one folder row does, or why it is refused.
 *
 * The target folder is a stored folder path, and the empty string is the
 * "All notes" root. The rules are the same as the Move to dialog, so the
 * pointer path and the keyboard path cannot disagree: nothing is written
 * unless every new path is free.
 */
export function planDrop(
  item: DragItem,
  toFolder: string,
  area: MoveArea,
  emptyFolders: readonly string[] = [],
): DropOutcome {
  const { notes } = area;
  if (item.kind === 'note') {
    // The note keeps the name that it has now.
    const name = baseNameOf(presentPath(notes, item));
    const from = joinNotePath(folderOf(item.path), name);
    const toPath = joinNotePath(toFolder, name);
    if (toPath === from) return { plan: null, problem: null };
    const moves: readonly PathMove[] = [{ fileId: item.fileId, from, toPath }];
    const problem = moveProblem(moves, area.namesInUse);
    if (problem !== null) return { plan: null, problem };
    return { plan: { moves, folderMove: null }, problem: null };
  }

  if (item.folder === '')
    return { plan: null, problem: 'There is no folder to move.' };
  if (isInside(toFolder, item.folder))
    return {
      plan: null,
      problem: intoItself,
    };
  const toName = folderName(item.folder);
  const target = joinNotePath(toFolder, toName);
  if (target === item.folder) return { plan: null, problem: null };
  const occupied =
    emptyFolders.includes(target) ||
    notes.some((note) =>
      note.path.toLowerCase().startsWith(`${target.toLowerCase()}/`),
    );
  if (occupied)
    return {
      plan: null,
      problem: folderTaken(toName),
    };
  const moves = folderMoves(notes, item.folder, target);
  const problem =
    moves.length > 0
      ? moveProblem(moves, area.namesInUse)
      : folderGoneProblem(item.folder, emptyFolders);
  if (problem !== null) return { plan: null, problem };
  return {
    plan: { moves, folderMove: { from: item.folder, to: target } },
    problem: null,
  };
}

/** What a move of several rows does, once it is known to be possible. */
export type MovePlan = {
  /** The notes that change path. */
  readonly moves: readonly PathMove[];
  /** The folder rewrites the move implies, one for each folder that moves. */
  readonly folderMoves: readonly {
    readonly from: string;
    readonly to: string;
  }[];
};

/** The outcome of a move of several rows. */
export type MoveOutcome = {
  /** `null` when the move changes nothing. */
  readonly plan: MovePlan | null;
  /** The one sentence that states why the move cannot run. */
  readonly problem: string | null;
};

/** Whether an item lies inside a folder that the same move carries. */
function insideMovedFolder(
  item: DragItem,
  folders: readonly string[],
): boolean {
  const path = item.kind === 'note' ? item.path : item.folder;
  return folders.some((folder) => path !== folder && isInside(path, folder));
}

/**
 * States what a move of several rows to one folder does, or why it is
 * refused.
 *
 * A row inside a folder of the same move travels with that folder, so it is
 * not moved twice. Each row follows the rule of a drop on one folder, and the
 * whole set is refused when one row is, or when two rows would land on one
 * name, so nothing moves unless everything can.
 */
export function planMove(
  items: readonly DragItem[],
  toFolder: string,
  area: MoveArea,
  emptyFolders: readonly string[] = [],
): MoveOutcome {
  const folders = items.flatMap((item) =>
    item.kind === 'folder' ? [item.folder] : [],
  );
  const outermost = items.filter((item) => !insideMovedFolder(item, folders));
  const moves: PathMove[] = [];
  const rewrites: { from: string; to: string }[] = [];
  for (const item of outermost) {
    const outcome = planDrop(item, toFolder, area, emptyFolders);
    if (outcome.problem !== null)
      return { plan: null, problem: outcome.problem };
    if (outcome.plan === null) continue;
    moves.push(...outcome.plan.moves);
    if (outcome.plan.folderMove !== null)
      rewrites.push(outcome.plan.folderMove);
  }
  const targets = rewrites.map((rewrite) => rewrite.to.toLowerCase());
  if (new Set(targets).size !== targets.length)
    return {
      plan: null,
      problem:
        'Two folders would take one name there. Move them one at a time.',
    };
  if (moves.length > 0) {
    const problem = moveProblem(moves, area.namesInUse);
    if (problem !== null) return { plan: null, problem };
  }
  if (moves.length === 0 && rewrites.length === 0)
    return { plan: null, problem: null };
  return { plan: { moves, folderMoves: rewrites }, problem: null };
}
