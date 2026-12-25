/**
 * What a person learns after files left a read-only folder.
 *
 * The server gives the mark of the folder to a new folder, and not to one that
 * already held a file. In the first case apps still cannot change the file, and
 * in the second case they can, so the person gets a message in both. Only the
 * server says which files and folders these are.
 */
import type { ReadOnlyFolder } from '@tidynotebook/api-client';
import type { AppAccessNews, OpenedFile } from '@tidynotebook/sync';
import { isInsideFolder } from './folder-selection.ts';
import { folderOf } from './note-name.ts';
import { isReadOnly } from './read-only-folders.ts';

/**
 * The news that are still true with the present marks.
 *
 * After a rename the mark goes from the old name of the folder to the new one,
 * so the new name then followed no other folder. A folder below another new one
 * needs no message of its own.
 */
export function trueAppAccess(
  marks: readonly ReadOnlyFolder[],
  { opened, markedFolders }: AppAccessNews,
): AppAccessNews {
  const marked = new Set(marks.map(({ path }) => path));
  const copied = marks
    .filter(
      ({ path, movedFrom }) =>
        movedFrom !== null &&
        marked.has(movedFrom) &&
        markedFolders.includes(path),
    )
    .map(({ path }) => path);
  return {
    opened: opened.filter(({ path }) => !isReadOnly(marks, folderOf(path))),
    markedFolders: copied.filter(
      (path) =>
        !copied.some((above) => above !== path && isInsideFolder(path, above)),
    ),
  };
}

/**
 * The opened files with their present paths. A person can move a file back
 * before they close the message.
 */
export function openedNow(
  marks: readonly ReadOnlyFolder[],
  opened: readonly OpenedFile[],
  paths: ReadonlyMap<string, string>,
): readonly OpenedFile[] {
  return opened
    .map(({ fileId, path }) => ({ fileId, path: paths.get(fileId) ?? path }))
    .filter(({ path }) => !isReadOnly(marks, folderOf(path)));
}
