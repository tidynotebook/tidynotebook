/** The saved searches that still name a tag by its name before a rename. */
import {
  renameTagFilters,
  type Favorite,
  type FavoriteChange,
} from '@tidynotebook/core';
import type { TagRename } from '@tidynotebook/api-client';
import { tagKey, tagWithin } from '@tidynotebook/markdown';
import { maxSavedSearch } from './saved-search.ts';
import { isOpen } from './tag-rename.ts';

/** The change of a name in a search: the tag that went away, and the new one. */
export type TagStep = { readonly from: string; readonly to: string };

/** The changes that put the new name of a tag into the saved searches. */
export function searchChanges(
  list: readonly Favorite[],
  { from, to }: TagStep,
): readonly FavoriteChange[] {
  const key = tagKey(from);
  const depth = from.split('/').length;
  return list.flatMap((item) => {
    if (item.kind !== 'search') return [];
    const query = renameTagFilters(item.query, (name) =>
      tagWithin(tagKey(name), key)
        ? [to, ...name.split('/').slice(depth)].join('/')
        : null,
    );
    if (query === item.query || query.length > maxSavedSearch) return [];
    const name = item.name === item.query ? query : item.name;
    return [{ type: 'replace', item, with: { ...item, query, name } }];
  });
}

/**
 * Whether the page of all tags has nothing to say about an old undo: each note
 * has its old tag again, and no saved search waits for a change. The newest undo
 * of the same names speaks for the saved searches.
 */
export function isSettledUndo(
  rename: TagRename,
  renames: readonly TagRename[],
  tags: readonly string[] | null,
  favourites: readonly Favorite[],
): boolean {
  if (rename.state !== 'undone' || rename.notUndone > 0) return false;
  const newest = renames.find(
    ({ state, from, to }) =>
      state === 'undone' && from === rename.from && to === rename.to,
  );
  if (newest?.renameId !== rename.renameId) return true;
  const step = tagStepOf(rename, renames, { mine: false, tags });
  return step === null || searchChanges(favourites, step).length === 0;
}

/**
 * What a complete rename, or its undo, changes for the saved searches.
 *
 * It is `null` when a newer rename gives the old name back. After an undo it
 * is `null` too, unless this page did the undo or the device knows that no
 * note has the tag: other notes can have had the new tag before the rename.
 */
export function tagStepOf(
  rename: TagRename,
  /** The renames of the workspace, the newest first. */
  renames: readonly TagRename[],
  {
    mine,
    tags,
  }: {
    readonly mine: boolean;
    /** The keys of all tags in the notes, or `null` when they are not known. */
    readonly tags: readonly string[] | null;
  },
): TagStep | null {
  if (isOpen(rename)) return null;
  const undone = rename.state === 'undone';
  const from = undone ? rename.to : rename.from;
  const key = tagKey(from);
  const newer = renames.slice(
    0,
    renames.findIndex(({ renameId }) => renameId === rename.renameId),
  );
  if (
    newer.some(
      (one) => one.state !== 'undone' && tagWithin(tagKey(one.to), key),
    )
  )
    return null;
  const gone = tags !== null && !tags.some((tag) => tagWithin(tag, key));
  return undone && !mine && !gone
    ? null
    : { from, to: undone ? rename.from : rename.to };
}
