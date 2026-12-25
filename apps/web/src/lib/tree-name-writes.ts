/**
 * The names that the tree shows while this device writes them.
 *
 * A rename of a large folder takes seconds to write. The row shows the new
 * name for that time, and every path stays the stored one, so no save, link or
 * second change can start from a name that is not stored. The rules are pure,
 * so `tree-name-writes.test.ts` states each one.
 */
import type { PathMove } from './folder-moves.ts';
import { isInsideFolder } from './folder-selection.ts';
import type { NoteSummary, TreeNode } from './note-list.ts';
import { baseNameOf, displayNoteName, folderOf } from './note-name.ts';
import type { TreeAction, TreeTarget } from './tree-actions.ts';
import type { RenameTarget } from './tree-rename.ts';
import { folderRowKey, noteRowKey } from './tree-rows.ts';

/** One rename that the tree shows before the list of notes does. */
export type NameWrite = {
  readonly target: RenameTarget;
  /** The path that the row gets. */
  readonly toPath: string;
  /**
   * The old path of each note that the list has not shown at another path yet.
   * The list can show the first notes of a write before the other ones.
   */
  readonly left: ReadonlyMap<string, string>;
};

/** The write of one planned rename, or `null` when the list names no note. */
export function nameWriteOf(
  target: RenameTarget,
  moves: readonly PathMove[],
  toFolder: string | null,
  notes: readonly NoteSummary[],
): NameWrite | null {
  const [first] = moves;
  const moving = new Set(moves.map((move) => move.fileId));
  const left = new Map(
    notes.flatMap(({ fileId, path }) =>
      moving.has(fileId) ? [[fileId, path] as const] : [],
    ),
  );
  if (first === undefined || left.size === 0) return null;
  return { target, toPath: toFolder ?? first.toPath, left };
}

/** The renames that the list does not show for each note yet. */
export function shownNameWrites(
  writes: readonly NameWrite[],
  notes: readonly NoteSummary[],
): readonly NameWrite[] {
  if (writes.length === 0) return writes;
  const paths = new Map(notes.map((note) => [note.fileId, note.path]));
  const next = writes.map((write) => {
    const left = new Map(
      [...write.left].filter(([fileId, path]) => paths.get(fileId) === path),
    );
    return left.size === write.left.size ? write : { ...write, left };
  });
  return next.every((write, index) => write === writes[index])
    ? writes
    : next.filter((write) => write.left.size > 0);
}

const rowKeyOf = (target: RenameTarget): string =>
  target.kind === 'note'
    ? noteRowKey(target.fileId)
    : folderRowKey(target.path);

/** The new name of one row, or `undefined` when no write changes it. */
export function writtenName(
  writes: readonly NameWrite[],
  key: string,
): string | undefined {
  const write = writes.find(({ target }) => rowKeyOf(target) === key);
  if (write === undefined) return undefined;
  const name = baseNameOf(write.toPath);
  return write.target.kind === 'note' ? displayNoteName(name) : name;
}

/** The key that a row of a renamed folder gets, or `undefined`. */
export function keyAfterWrite(
  writes: readonly NameWrite[],
  key: string,
): string | undefined {
  for (const { target, toPath } of writes) {
    if (target.kind === 'note') continue;
    const from = folderRowKey(target.path);
    if (isInsideFolder(key, from))
      return folderRowKey(toPath) + key.slice(from.length);
  }
  return undefined;
}

/** What a person can still do with a row while a rename changes its path. */
const freeActions: ReadonlySet<TreeAction> = new Set([
  'open',
  'history',
  'favourite',
  'copy-link',
  'export',
]);

function changes(write: NameWrite, target: TreeTarget): boolean {
  const { target: renamed } = write;
  if (renamed.kind === 'note')
    return target.kind === 'note'
      ? target.fileId === renamed.fileId
      : isInsideFolder(folderOf(renamed.path), target.path);
  const folder = target.kind === 'note' ? folderOf(target.path) : target.path;
  return (
    isInsideFolder(folder, renamed.path) ||
    (target.kind === 'folder' && isInsideFolder(renamed.path, folder))
  );
}

/**
 * Whether an action must wait for a rename that this device still writes. It
 * would act on the path of before the rename, and could undo it for a note.
 */
export function waitsForName(
  writes: readonly NameWrite[],
  action: TreeAction,
  targets: readonly TreeTarget[],
): boolean {
  return (
    !freeActions.has(action) &&
    writes.some((write) => targets.some((target) => changes(write, target)))
  );
}

/** What the tree says when a row must wait for its new name. */
export const nameWaitsText =
  'The new name is not saved yet. Try again in a moment.';

/**
 * The nodes without the new place of a renamed folder. An empty folder that
 * the person made follows the rename before the list shows its notes, and the
 * folder would show two times.
 */
export function withoutNewPlaces(
  nodes: readonly TreeNode[],
  writes: readonly NameWrite[],
): readonly TreeNode[] {
  const places = new Set(
    writes.flatMap(({ target, toPath }) =>
      target.kind === 'folder' ? [toPath] : [],
    ),
  );
  if (places.size === 0) return nodes;
  const keep = (level: readonly TreeNode[]): readonly TreeNode[] =>
    level
      .filter((node) => node.kind === 'note' || !places.has(node.fullPath))
      .map((node) =>
        node.kind === 'note'
          ? node
          : { ...node, children: keep(node.children) },
      );
  return keep(nodes);
}
