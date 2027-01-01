import { rowPadding, contentEdgeRowClassName } from './control-classes.ts';

/**
 * One row of a list of things.
 *
 * The row reads `rowClassName`, the one recipe of a row, so a list row, a tree
 * row and a menu row are one size, one radius and one focus treatment. Rows
 * separate by space and by fill and never by a rule.
 *
 * A row is a container by default: the caller puts a link or a button inside
 * it, the interactive element stays native and keeps its own accessible name,
 * and the row itself promises nothing. `href` or `onClick` makes the whole row
 * the control, which is what a tree row and a footer row of the sidebar need.
 * `selected` is a choice a person made and `current` is the route that is
 * open; both read as one mark.
 */
export type RowDensity = 'tree' | 'setting' | 'menu';

export function listRowClasses(
  density: RowDensity,
  contentEdge = false,
  ownsTouchTarget = false,
): string {
  return density === 'setting'
    ? `ui-settings-row ui-setting-fill fine:isolate fine:before:pointer-events-auto fine:before:absolute fine:before:inset-y-0 fine:before:-inset-x-2 fine:before:-z-10 fine:before:rounded-md fine:before:bg-inherit text-left relative flex min-w-0 w-full items-center gap-4 py-3 px-0 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:border-b after:border-edge-subtle last:after:hidden ${contentEdge ? '' : 'coarse:px-4 coarse:after:inset-x-4'}`
    : `flex min-w-0 w-full items-center gap-2 rounded-md text-left coarse:rounded-lg ${ownsTouchTarget ? 'py-tree-row coarse:py-0' : rowPadding[density === 'menu' ? 'menu' : 'compact']} ${contentEdge ? 'px-0 ' + contentEdgeRowClassName : 'px-2 narrow-coarse:px-3'}`;
}

/** The colour of the label of a row. A row that is not available is muted. */
export function rowLabelTone(
  tone: 'accent' | 'danger' | undefined,
  state: {
    readonly disabled?: boolean | undefined;
    readonly 'aria-disabled'?: boolean | 'true' | 'false' | undefined;
  },
): string {
  if (state.disabled || state['aria-disabled'] === true) return 'text-muted';
  if (tone === 'danger') return 'text-danger';
  return tone === 'accent' ? 'text-accent' : 'text-strong';
}
