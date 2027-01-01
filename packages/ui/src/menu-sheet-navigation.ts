import { resolveMenuPath } from './menu-groups.ts';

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
