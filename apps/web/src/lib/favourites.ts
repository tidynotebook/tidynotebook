/**
 * The favourites of the member, as this device holds them.
 *
 * The device keeps the last list of the server and the changes that the server
 * does not have yet, so favourites work with no connection and a change shows
 * at once. The rules here are pure; `shell/favourites-store.ts` sends the
 * changes.
 */
import type { Favorite, FavoriteChange } from '@tidynotebook/core';
import { cachedObject } from './member-settings.ts';
import type { NoteSummary } from './note-list.ts';
import { baseNameOf, displayNoteName } from './note-name.ts';

export type HeldFavourites = {
  /** The last list of the server. */
  readonly items: readonly Favorite[];
  /** What the person did since then, in order. */
  readonly pending: readonly FavoriteChange[];
  /**
   * The first of these changes, which went to the server together. They stay
   * one batch until the server answers, so a second send is known as the same.
   */
  readonly batch: { readonly id: string; readonly count: number } | null;
  /** Counts the answers, so a tab knows that another tab took one. */
  readonly round: number;
};

export const noFavourites: HeldFavourites = {
  items: [],
  pending: [],
  batch: null,
  round: 0,
};

function text(value: unknown, key: string): string | null {
  if (value === null || typeof value !== 'object') return null;
  const found: unknown = Object.entries(value).find(
    ([name]) => name === key,
  )?.[1];
  return typeof found === 'string' && found !== '' ? found : null;
}

function member(value: unknown, key: string): unknown {
  return value !== null && typeof value === 'object'
    ? Object.entries(value).find(([name]) => name === key)?.[1]
    : undefined;
}

/** One item, or `null` for a kind that this version does not know. */
function itemOf(value: unknown): Favorite | null {
  const kind = text(value, 'kind');
  const fileId = text(value, 'fileId');
  const path = text(value, 'path');
  if (kind === 'note' && fileId !== null) return { kind, fileId };
  if (kind === 'folder' && path !== null) return { kind, path };
  const query = text(value, 'query');
  const name = text(value, 'name');
  if (kind === 'search' && query !== null && name !== null)
    return { kind, query, name };
  return null;
}

function changeOf(value: unknown): FavoriteChange | null {
  const type = text(value, 'type');
  const item = itemOf(member(value, 'item'));
  if (item === null) return null;
  if (type === 'add' || type === 'remove') return { type, item };
  if (type === 'move') {
    const named = member(value, 'before');
    const before = itemOf(named);
    return named !== null && before === null ? null : { type, item, before };
  }
  const next = itemOf(member(value, 'with'));
  return type === 'replace' && next !== null
    ? { type, item, with: next }
    : null;
}

function listOf<T>(value: unknown, read: (entry: unknown) => T | null): T[] {
  return Array.isArray(value)
    ? value.flatMap((entry) => {
        const found = read(entry);
        return found === null ? [] : [found];
      })
    : [];
}

/** The favourites of a kept copy, or `null` when there is no copy. */
export function parseFavourites(source: string | null): HeldFavourites | null {
  const held = cachedObject(source);
  if (held === null) return null;
  const pending = listOf(held['pending'], changeOf);
  const id = text(held['batch'], 'id');
  const count = member(held['batch'], 'count');
  const { round } = held;
  return {
    items: listOf(held['items'], itemOf),
    pending,
    batch:
      id !== null &&
      typeof count === 'number' &&
      count > 0 &&
      count <= pending.length
        ? { id, count }
        : null,
    round: typeof round === 'number' ? round : 0,
  };
}

/** One favourite that the sidebar shows. */
export type FavouriteRow = {
  readonly item: Favorite;
  readonly name: string;
  /** Where the note or the folder is, or the query, for a tooltip. */
  readonly path: string;
};

/**
 * The favourites that exist in this workspace now, in the order of the person.
 *
 * A note in Trash and a folder that is gone keep their place in the list and
 * show no row, so a restored note comes back where it was. A saved search
 * always has a row.
 */
export function favouriteRows(
  list: readonly Favorite[],
  notes: readonly NoteSummary[],
  folders: readonly string[],
): readonly FavouriteRow[] {
  if (list.length === 0) return [];
  const paths = new Map(notes.map((note) => [note.fileId, note.path]));
  const known = new Set(folders);
  return list.flatMap((item): readonly FavouriteRow[] => {
    if (item.kind === 'search')
      return [{ item, name: item.name, path: item.query }];
    const path =
      item.kind === 'note'
        ? paths.get(item.fileId)
        : known.has(item.path)
          ? item.path
          : undefined;
    if (path === undefined) return [];
    const base = baseNameOf(path);
    return [
      {
        item,
        name: item.kind === 'note' ? displayNoteName(base) : base,
        path: item.kind === 'note' ? displayNoteName(path) : path,
      },
    ];
  });
}

/**
 * The change that puts a row at another place of the shown rows, or `null` when
 * it stays. A favourite with no row keeps its place among its neighbours.
 */
export function moveToPlace(
  rows: readonly FavouriteRow[],
  from: number,
  to: number,
): FavoriteChange | null {
  const moved = rows[from];
  if (moved === undefined || from === to || to < 0 || to >= rows.length)
    return null;
  const others = rows.toSpliced(from, 1);
  return { type: 'move', item: moved.item, before: others[to]?.item ?? null };
}
