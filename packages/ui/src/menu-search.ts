import type { MenuItem } from './menu-row.tsx';

/**
 * A field at the top of a menu that filters its rows by name.
 *
 * The field filters the scrolling rows and never the pinned ones, so an
 * action such as New workspace stays in reach when nothing matches.
 */
export type MenuSearch = {
  /** The accessible name of the field, such as "Search workspaces". */
  readonly label: string;
  readonly placeholder?: string;
  /** The text that shows when no row matches the query. */
  readonly empty: (query: string) => string;
};

const marks = /\p{M}/gu;

/**
 * A text for a match that ignores case and accents.
 *
 * JavaScript has no full case folding. Upper case and then lower case folds
 * "ß" to "ss", and the final sigma "ς" that lower case gives at the end of a
 * word becomes the plain "σ" of a query.
 */
function folded(text: string): string {
  return text
    .normalize('NFD')
    .replace(marks, '')
    .toUpperCase()
    .toLowerCase()
    .replaceAll('ς', 'σ');
}

/** The rows whose label holds the query, ignoring case and accents. */
export function filterMenuItems(
  items: readonly MenuItem[],
  query: string,
): readonly MenuItem[] {
  const wanted = folded(query.trim());
  if (wanted === '') return items;
  return items.filter((item) => folded(item.label).includes(wanted));
}
