/**
 * What the screens say about the folders that apps can only read.
 *
 * The server holds the marks and applies them. A mark holds for the folder and
 * for each folder below it, and it follows a rename.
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

/**
 * The folders without a note that a rename took along. The server learns the
 * new name of every other folder from its notes.
 */
export function movedEmptyFolders(
  emptyFolders: readonly string[],
  paths: readonly string[],
  { from, to }: FolderMove,
): readonly FolderMove[] {
  const inside = new Set(
    emptyFolders
      .flatMap(withFoldersAbove)
      .filter((folder) => isInsideFolder(folder, from)),
  );
  const held = new Set(
    paths.flatMap((path) => withFoldersAbove(folderOf(path))),
  );
  return [...inside]
    .map((folder) => ({ from: folder, to: to + folder.slice(from.length) }))
    .filter((move) => !held.has(move.from) && !held.has(move.to));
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

/**
 * The new folder that took the mark of a folder that is still marked.
 *
 * After a clear rename the old mark is gone and there is nothing to say. When
 * the old mark stays, the person possibly wanted to take the note out of the
 * read-only folder.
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
