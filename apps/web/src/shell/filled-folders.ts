import { ancestorFolders } from '../lib/note-list.ts';

type ListedNote = { readonly fileId: string; readonly path: string };

/**
 * The folders in which notes came, and no note of `before` is still there.
 * `before` holds the path of each note by its identifier.
 */
export function filledFolders(
  before: ReadonlyMap<string, string>,
  notes: readonly ListedNote[],
): readonly string[] {
  const came = notes.filter(({ fileId, path }) => before.get(fileId) !== path);
  const folders = new Set(came.flatMap(({ path }) => ancestorFolders(path)));
  if (folders.size === 0) return [];
  for (const { fileId, path } of notes) {
    const last = before.get(fileId);
    if (last === undefined) continue;
    for (const folder of ancestorFolders(path))
      if (last.startsWith(folder + '/')) folders.delete(folder);
  }
  return [...folders];
}
