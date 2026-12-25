/**
 * The favourites of one member in one workspace, in the order of the member.
 *
 * A device sends what a person did, as changes, and never a whole list. The
 * server applies the changes to the list that it holds, and the device applies
 * the changes that still wait to the last list it got. So the changes of two
 * devices, also of one that was offline, meet in one list. The changes travel
 * in a batch with an identifier, and the server applies each batch one time, so
 * a device can send a batch again when its answer was lost.
 */

/**
 * One note, by its identifier, one folder, by its stored path, or one search, by
 * its query. The name of a search is only for the person.
 */
export type Favorite =
  | { readonly kind: 'note'; readonly fileId: string }
  | { readonly kind: 'folder'; readonly path: string }
  | {
      readonly kind: 'search';
      readonly query: string;
      readonly name: string;
    };

export type FavoriteChange =
  /** Puts the item at the end, or changes nothing when it is in the list. */
  | { readonly type: 'add'; readonly item: Favorite }
  | { readonly type: 'remove'; readonly item: Favorite }
  /** Puts the item in front of another one, or at the end for `null`. */
  | {
      readonly type: 'move';
      readonly item: Favorite;
      readonly before: Favorite | null;
    }
  /**
   * Puts another item in the place of the item, after a folder moved or a
   * search got another name.
   */
  | {
      readonly type: 'replace';
      readonly item: Favorite;
      readonly with: Favorite;
    };

/** The favourites of one member in one workspace, as the server keeps them. */
export type StoredFavorites = {
  readonly items: readonly Favorite[];
  /** The last batches that the server applied, the newest one last. */
  readonly batches: readonly string[];
};

/** The most favourites of one member in one workspace. */
export const maxFavorites = 200;

/** The text that names one favourite among the others. */
export function favoriteKey(item: Favorite): string {
  if (item.kind === 'note') return `note:${item.fileId}`;
  return item.kind === 'folder'
    ? `folder:${item.path}`
    : `search:${item.query}`;
}

function changed(
  list: readonly Favorite[],
  change: FavoriteChange,
): readonly Favorite[] {
  const key = favoriteKey(change.item);
  const at = list.findIndex((item) => favoriteKey(item) === key);
  if (change.type === 'add')
    return at !== -1 || list.length >= maxFavorites
      ? list
      : [...list, change.item];
  const held = list[at];
  if (held === undefined) return list;
  const others = list.toSpliced(at, 1);
  if (change.type === 'remove') return others;
  if (change.type === 'replace') {
    const next = favoriteKey(change.with);
    return others.some((item) => favoriteKey(item) === next)
      ? others
      : list.with(at, change.with);
  }
  if (change.before === null) return [...others, held];
  const target = favoriteKey(change.before);
  const place = others.findIndex((item) => favoriteKey(item) === target);
  return place === -1 ? list : others.toSpliced(place, 0, held);
}

/** The list after some changes, in their order. */
export function applyFavoriteChanges(
  list: readonly Favorite[],
  changes: readonly FavoriteChange[],
): readonly Favorite[] {
  return changes.reduce(changed, list);
}

/**
 * The changes that let the favourite folders follow a folder that moved or got
 * another name, with each folder inside it.
 */
export function followMovedFolder(
  list: readonly Favorite[],
  from: string,
  to: string,
): readonly FavoriteChange[] {
  if (from === '' || to === '') return [];
  return list.flatMap((item): readonly FavoriteChange[] =>
    item.kind === 'folder' &&
    (item.path === from || item.path.startsWith(`${from}/`))
      ? [
          {
            type: 'replace',
            item,
            with: { kind: 'folder', path: to + item.path.slice(from.length) },
          },
        ]
      : [],
  );
}
