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

export type AppAccessNotice =
  /** Apps can change these files now. */
  | { readonly kind: 'opened'; readonly files: readonly OpenedFile[] }
  /** The new folder took the mark of a folder that is still marked. */
  | { readonly kind: 'copied'; readonly folder: string };

/**
 * The messages that are still true with the present marks.
 *
 * After a rename the mark goes from the old name of the folder to the new one,
 * so the new name then followed no other folder.
 */
export function appAccessNotices(
  marks: readonly ReadOnlyFolder[],
  { opened, markedFolders }: AppAccessNews,
): readonly AppAccessNotice[] {
  const files = opened.filter(({ path }) => !isReadOnly(marks, folderOf(path)));
  const marked = new Set(marks.map(({ path }) => path));
  const copied = marks
    .filter(
      ({ path, movedFrom }) =>
        movedFrom !== null &&
        marked.has(movedFrom) &&
        markedFolders.includes(path),
    )
    .map(({ path }) => path);
  return [
    ...(files.length > 0 ? [{ kind: 'opened', files } as const] : []),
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
