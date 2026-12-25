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
 * The full case foldings that lower case leaves out. Compatibility
 * decomposition already folds the ligatures, the long s and the Greek
 * symbol forms.
 */
const foldings: Readonly<Record<string, string>> = { ß: 'ss', ς: 'σ' };

/**
 * A text for a match that ignores case and accents.
 *
 * JavaScript has no Unicode case folding, so this is lower case after a
 * compatibility decomposition, with the full foldings above. It keeps the
 * dotless "ı" apart from "i", as case folding does, and folds "ẞ" and "ß"
 * to "ss". The marks go after the lower case too, because lower case can
 * add one, as in the dotted capital "İ".
 */
function folded(text: string): string {
  return text
    .normalize('NFKD')
    .replace(marks, '')
    .toLowerCase()
    .replace(/[ßς]/gu, (letter) => foldings[letter] ?? letter)
    .normalize('NFKD')
    .replace(marks, '');
}

/**
 * The rows whose label holds the query, or with another name that starts with
 * it, ignoring case and accents.
 */
export function filterMenuItems(
  items: readonly MenuItem[],
  query: string,
): readonly MenuItem[] {
  const wanted = folded(query.trim());
  if (wanted === '') return items;
  return items.filter(
    ({ label, keywords = [] }) =>
      folded(label).includes(wanted) ||
      keywords.some((name) => folded(name).startsWith(wanted)),
  );
}
