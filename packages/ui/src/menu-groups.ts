/**
 * Where a menu draws the hairline between two groups of rows.
 *
 * A row can name a group. Rows of one group sit together, and a hairline
 * separates one group from the next, so a menu of alternatives that come in
 * sets, such as the orders of the Sort notes menu, reads as sets. A row with
 * no group is a group of its own, so a menu that names no group draws no line.
 *
 * `menu.tsx` is JSX, so no unit test can load it. The rule lives here and
 * `menu-groups.test.ts` holds it.
 */

/** Tells whether the row at `index` starts a group after an earlier one. */
export function startsGroup(
  items: readonly { readonly group?: string | undefined }[],
  index: number,
): boolean {
  if (index <= 0 || index >= items.length) return false;
  const group = items[index]?.group;
  const previous = items[index - 1]?.group;
  if (group === undefined && previous === undefined) return false;
  return group !== previous;
}

export function resolveMenuPath<
  Item extends { readonly id: string; readonly submenu?: readonly Item[] },
>(items: readonly Item[], path: readonly string[]) {
  let rows = items;
  let parentRows = items;
  let submenu: Item | undefined;
  for (const id of path) {
    const item = rows.find((row) => row.id === id);
    if (!item?.submenu) return null;
    submenu = item;
    parentRows = rows;
    rows = item.submenu;
  }
  return { submenu, parentRows };
}

export type MenuSheetNavigation = {
  readonly path: readonly string[];
  readonly focus: string | null;
};

export function readMenuSheet<
  Item extends { readonly id: string; readonly submenu?: readonly Item[] },
>(items: readonly Item[], navigation: MenuSheetNavigation) {
  const current = resolveMenuPath(items, navigation.path);
  return current
    ? { navigation, submenu: current.submenu }
    : { navigation: { path: [], focus: '' }, submenu: undefined };
}

export function menuSheetKeyIndex(key: string, current: number, count: number) {
  if (count === 0) return -1;
  switch (key) {
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    case 'ArrowDown':
      return (current + 1) % count;
    case 'ArrowUp':
      return (Math.max(current, 0) + count - 1) % count;
    default:
      return -1;
  }
}
