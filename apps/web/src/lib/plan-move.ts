/**
 * What a drop or a move of rows to one folder does.
 *
 * The tree loads this module when a drag starts, and the Move to dialog loads
 * it with itself. The first screen does not need it.
 */
import {
  folderMoves,
  moveProblem,
  type DragItem,
  type MoveArea,
  type PathMove,
} from './folder-moves.ts';
import { baseNameOf, joinNotePath } from './note-name.ts';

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

/** Whether `inner` is the folder `outer` itself or a folder inside it. */
function isInside(inner: string, outer: string): boolean {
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
    const toPath = joinNotePath(toFolder, baseNameOf(item.path));
    if (toPath === item.path) return { plan: null, problem: null };
    const moves: readonly PathMove[] = [{ fileId: item.fileId, toPath }];
    const problem = moveProblem(moves, area.namesInUse);
    if (problem !== null) return { plan: null, problem };
    return { plan: { moves, folderMove: null }, problem: null };
  }

  if (item.folder === '')
    return { plan: null, problem: 'There is no folder to move.' };
  if (isInside(toFolder, item.folder))
    return {
      plan: null,
      problem: 'A folder cannot move into itself. Choose another folder.',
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
      problem: `A folder named ${toName} already exists there. Choose a different name.`,
    };
  const moves = folderMoves(notes, item.folder, target);
  if (moves.length > 0) {
    const problem = moveProblem(moves, area.namesInUse);
    if (problem !== null) return { plan: null, problem };
  }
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
