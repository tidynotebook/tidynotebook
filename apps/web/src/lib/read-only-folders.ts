/**
 * What the screens say about the folders that apps can only read.
 *
 * The server holds the marks and applies them. A mark holds for the folder and
 * for each folder below it. The server copies the mark to a new folder that gets
 * a note from a marked one, and the app takes it from the old name of a folder
 * that the person moved.
 */
import type { ReadOnlyFolder } from '@tidynotebook/api-client';
import type { PathMove } from './folder-moves.ts';
import { isInsideFolder } from './folder-selection.ts';
import { folderOf } from './note-name.ts';

/** Whether apps can only read one folder, and which mark says so. */
export type FolderAppAccess =
  | { readonly kind: 'write' }
  | { readonly kind: 'marked' }
  /** A folder above this one has the mark, so the switch belongs to it. */
  | { readonly kind: 'marked-above'; readonly folder: string };

export function folderAppAccess(
  marks: readonly ReadOnlyFolder[],
  folder: string,
): FolderAppAccess {
  const above = marks.find(
    ({ path }) => path !== folder && isInsideFolder(folder, path),
  );
  if (above !== undefined) return { kind: 'marked-above', folder: above.path };
  return marks.some(({ path }) => path === folder)
    ? { kind: 'marked' }
    : { kind: 'write' };
}

/** Whether apps can only read a folder, by its own mark or one above it. */
export const isReadOnly = (
  marks: readonly ReadOnlyFolder[],
  folder: string,
): boolean => folderAppAccess(marks, folder).kind !== 'write';

/** The new path of one folder. */
export type FolderMove = { readonly from: string; readonly to: string };

/** A folder with each folder above it. */
function withFoldersAbove(folder: string): readonly string[] {
  const parts = folder === '' ? [] : folder.split('/');
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

/** The folders that hold a note for the first time after some moves. */
export function newFoldersOf(
  paths: readonly string[],
  moves: readonly PathMove[],
): readonly string[] {
  const held = new Set(
    paths.flatMap((path) => withFoldersAbove(folderOf(path))),
  );
  const entered = moves.flatMap(({ toPath }) =>
    withFoldersAbove(folderOf(toPath)),
  );
  return [...new Set(entered)].filter((folder) => !held.has(folder));
}

/** Whether the server has each moved note at its new path. */
export function movesAccepted(
  notes: readonly {
    readonly fileId: string;
    readonly path: string;
    readonly unsent: boolean;
  }[],
  moves: readonly PathMove[],
): boolean {
  const byId = new Map(notes.map((note) => [note.fileId, note]));
  return moves.every(({ fileId, toPath }) => {
    const note = byId.get(fileId);
    return note?.path === toPath && !note.unsent;
  });
}

/** Whether the server has the notes of the moved folders, as the list shows. */
export function notesUploaded(
  notes: readonly { readonly path: string; readonly unsent: boolean }[],
  moves: readonly FolderMove[],
): boolean {
  const folders = moves.flatMap(({ from, to }) => [from, to]);
  return !notes.some(
    ({ path, unsent }) =>
      unsent &&
      folders.some((folder) => isInsideFolder(folderOf(path), folder)),
  );
}

/** The path of a folder after some moves, in their order. */
const pathAfter = (moves: readonly FolderMove[], folder: string): string =>
  moves.reduce(
    (at, { from, to }) =>
      isInsideFolder(at, from) ? to + at.slice(from.length) : at,
    folder,
  );

/**
 * The marks that go to a new name after some moves of folders, in their order.
 *
 * A folder never moves to a name that this device knows. When the server has
 * notes of another device there, they become read-only too, which is the safe
 * side. A mark that the server copied for its notes already is at the new name.
 *
 * A move with `from` equal to `to` is a mark for one more folder, if there is
 * one: after a marked folder left its name, another folder possibly had that
 * name, showed the mark, and left too.
 */
export function markMoves(
  marks: readonly ReadOnlyFolder[],
  moves: readonly FolderMove[],
): readonly FolderMove[] {
  const marked = new Set(marks.map(({ path }) => path));
  const more = new Set<string>();
  let left: readonly FolderMove[] = marks.flatMap(({ path, movedFrom }) => {
    const [to = path, ...others] = moves.flatMap(({ from }, index) =>
      isInsideFolder(path, from) ? [pathAfter(moves.slice(index), path)] : [],
    );
    for (const other of others)
      if (other !== to && other !== path) more.add(other);
    return to === path || (movedFrom !== null && marked.has(to))
      ? []
      : [{ from: path, to }];
  });
  const ordered: FolderMove[] = [];
  // A name must be free before another mark takes it. Folders that exchanged
  // their names leave no free name, and their marks are right as they are.
  for (;;) {
    const next = left.find(
      ({ to }) => !left.some((other) => other.from === to),
    );
    if (next === undefined) break;
    ordered.push(next);
    left = left.filter((move) => move !== next);
  }
  return [...ordered, ...[...more].map((path) => ({ from: path, to: path }))];
}

/**
 * The new names that need a mark before the server has the moved notes.
 *
 * A name that a folder must leave first gets none: the server still has the
 * notes of that folder there, and the mark would then follow them.
 */
export function newNamesToMark(
  marks: readonly ReadOnlyFolder[],
  moves: readonly FolderMove[],
): readonly string[] {
  const names = new Set(markMoves(marks, moves).map(({ to }) => to));
  return [...names].filter(
    (name) => pathAfter(moves, name) === name && !isReadOnly(marks, name),
  );
}

/**
 * The new folder that took the mark of a folder that is still marked. The person
 * possibly wanted to take the note out of the read-only folder.
 */
export function folderWithCopiedMark(
  marks: readonly ReadOnlyFolder[],
  newFolders: readonly string[],
): string | null {
  const marked = new Set(marks.map(({ path }) => path));
  const copy = marks.find(
    ({ path, movedFrom }) =>
      newFolders.includes(path) && movedFrom !== null && marked.has(movedFrom),
  );
  return copy?.path ?? null;
}
