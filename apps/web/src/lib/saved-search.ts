/** The searches that a person keeps among the favourites. */
import type { Favorite } from '@tidynotebook/core';

export type SavedSearch = Extract<Favorite, { readonly kind: 'search' }>;

/** The most characters of a saved search, and of its name. */
export const maxSavedSearch = 256;

/** The text on one line, as the server takes it, or `null` when it cannot. */
function plainLine(text: string): string | null {
  const line = text.replace(/\p{Cc}+/gu, ' ').trim();
  return line === '' || line.length > maxSavedSearch || !line.isWellFormed()
    ? null
    : line;
}

/**
 * The favourite of a query, or `null` for a query that cannot be one. More
 * spaces find the same notes, so they make no second favourite.
 */
export function savedSearchOf(query: string): SavedSearch | null {
  const line = plainLine(query.replace(/\s+/g, ' '));
  return line === null ? null : { kind: 'search', query: line, name: line };
}

/**
 * The search with the name that a person typed. No name gives it the name that
 * it had at first, and `null` means that the name is too long.
 */
export function renamedSearch(
  search: SavedSearch,
  typed: string,
): SavedSearch | null {
  const name = typed.trim() === '' ? search.query : plainLine(typed);
  return name === null ? null : { ...search, name };
}
