/**
 * What a person learns after notes left a read-only folder.
 *
 * The server gives the mark of the folder to a new folder, and not to one that
 * already held a note. In the first case apps still cannot change the note, and
 * in the second case they can, so the person gets a message in both.
 */
import type { ReadOnlyFolder } from '@tidynotebook/api-client';
import type { PathMove } from './folder-moves.ts';
import { isInsideFolder } from './folder-selection.ts';
import { folderOf } from './note-name.ts';
import {
  isReadOnly,
  newFoldersOf,
  pathAfter,
  type FolderMove,
} from './read-only-folders.ts';

/** A note that went to another folder, with both paths of the note. */
export type NoteMove = FolderMove & { readonly fileId: string };

export type NoteMoves = {
  readonly notes: readonly NoteMove[];
  /** The folders that got their first note with these moves. */
  readonly newFolders: readonly string[];
  /** The folders that moved as a whole, the oldest first. */
  readonly folders: readonly FolderMove[];
};

export const noNoteMoves: NoteMoves = {
  notes: [],
  newFolders: [],
  folders: [],
};

/** The moves that take a note out of a folder. */
export function noteMovesOf(
  notes: readonly { readonly fileId: string; readonly path: string }[],
  paths: readonly string[],
  moves: readonly PathMove[],
): NoteMoves {
  const pathOf = new Map(notes.map(({ fileId, path }) => [fileId, path]));
  const out = moves.flatMap(({ fileId, toPath }) => {
    const from = pathOf.get(fileId) ?? '';
    const folder = folderOf(from);
    return folder === '' || folder === folderOf(toPath)
      ? []
      : [{ fileId, from, to: toPath }];
  });
  return {
    notes: out,
    newFolders: newFoldersOf(
      paths,
      out.map(({ fileId, to }) => ({ fileId, toPath: to })),
    ),
    folders: [],
  };
}

/** Joins later moves. A note that moved two times keeps its first path. */
export function withNoteMoves(kept: NoteMoves, next: NoteMoves): NoteMoves {
  const notes = new Map(kept.notes.map((note) => [note.fileId, note]));
  for (const note of next.notes)
    notes.set(note.fileId, {
      ...note,
      from: notes.get(note.fileId)?.from ?? note.from,
    });
  return {
    notes: [...notes.values()],
    newFolders: [...new Set([...kept.newFolders, ...next.newFolders])],
    folders: [...kept.folders, ...next.folders],
  };
}

/** The moves that are left when the person has the message of some notes. */
export function withoutNotes(
  kept: NoteMoves,
  fileIds: ReadonlySet<string>,
): NoteMoves {
  const notes = kept.notes.filter(({ fileId }) => !fileIds.has(fileId));
  return notes.length === 0 ? noNoteMoves : { ...kept, notes };
}

export type NoteMoveNotice =
  /** Apps can change these notes now. */
  | { readonly kind: 'opened'; readonly notes: readonly NoteMove[] }
  /** The new folder took the mark of a folder that is still marked. */
  | { readonly kind: 'copied'; readonly folder: string };

/** Whether a note was read-only at its former path. */
function wasReadOnly(
  marks: readonly ReadOnlyFolder[],
  folders: readonly FolderMove[],
  { from, to }: NoteMove,
): boolean {
  const left = folderOf(from);
  const now = folderOf(to);
  return (
    isReadOnly(marks, pathAfter(folders, left)) ||
    marks.some(
      ({ path }) =>
        isInsideFolder(left, path) &&
        // This mark goes to the new name of its folder with the note.
        !isInsideFolder(now, pathAfter(folders, path)),
    )
  );
}

/** The messages for moves that the server has, with the marks after them. */
export function noteMoveNotices(
  marks: readonly ReadOnlyFolder[],
  { notes, newFolders, folders }: NoteMoves,
): readonly NoteMoveNotice[] {
  const opened = notes.filter(
    (note) =>
      !isReadOnly(marks, folderOf(note.to)) &&
      wasReadOnly(marks, folders, note),
  );
  const marked = new Set(marks.map(({ path }) => path));
  const copied = marks
    .filter(
      ({ path, movedFrom }) =>
        movedFrom !== null &&
        marked.has(movedFrom) &&
        newFolders.includes(path) &&
        pathAfter(folders, movedFrom) !== path &&
        notes.some(({ to }) => isInsideFolder(folderOf(to), path)),
    )
    .map(({ path }) => path);
  return [
    ...(opened.length > 0 ? [{ kind: 'opened', notes: opened } as const] : []),
    ...copied
      .filter(
        (path) =>
          !copied.some(
            (above) => above !== path && isInsideFolder(path, above),
          ),
      )
      .map((folder) => ({ kind: 'copied', folder }) as const),
  ];
}
