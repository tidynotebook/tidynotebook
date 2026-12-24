/**
 * How one row of the folder tree states what it is.
 *
 * The tree shows two different things at the same time, and a person has to
 * tell them apart at a glance:
 *
 * - The **open note**, which is the note the screen next to the tree shows.
 * - The **selected folder**, which is the parent that New note and New folder
 *   use.
 *
 * Both marks are fills now, and neither is an edge. The open note takes the
 * mark of `rowClassName`, the one recipe of a row: the active surface, the
 * strong text and the medium weight. The selected folder takes the hover
 * surface, which is the quieter of the two fills, so a note sitting directly
 * under its own folder still reads as two rows. Nothing in the tree takes a
 * ring except a drop target, where the edge is the whole message and there is
 * no text to carry it.
 *
 * A level of the tree indents by the shared sidebar step and draws no guide
 * line. Names can wrap on touch, and the row grows with its name.
 *
 * A person can also build a selection of many rows. A row of it takes the fill
 * of a chosen row, and while it exists the open note keeps its strong text and
 * gives up its fill, so the fill names the rows that an action acts on.
 *
 * Every token here is proved on every surface by `theme.test.ts` in
 * `packages/ui`: `textStrong` meets 4.5 to 1 on the sidebar surface and on
 * both fills, and `focus` meets the 3 to 1 non-text minimum.
 */
import { rowClassName } from '@tidynotebook/ui';

/** What one row of the tree is right now. */
export type TreeRowState = {
  /** A phone drawer lets each name determine the row height. */
  readonly wrapOnPhone?: boolean | undefined;
  readonly ownsTouchTarget?: boolean | undefined;
  /** The row is the note that the screen next to the tree shows. */
  readonly open?: boolean | undefined;
  /** The row is the folder that a create action uses as its parent. */
  readonly selected?: boolean | undefined;
  /** The row is in a selection that a person built. */
  readonly picked?: boolean | undefined;
  /** Some row of the tree is in such a selection. */
  readonly selecting?: boolean | undefined;
  /** A dragged row is over this row and it accepts the drop. */
  readonly dropTarget?: boolean | undefined;
};

/**
 * The classes of the container of one tree row.
 *
 * The container is the row: it carries the fill, the hover and the mark, and
 * the name control and the two icon actions sit inside it, so the pointer
 * answer covers the same box a person aims at. It is the `group` of the row,
 * which is what an action that appears on hover reads.
 */
export function treeRowClassName(state: TreeRowState = {}): string {
  // While a person builds a selection, the fill of a chosen row is the mark
  // of the rows an action acts on, and the open note keeps its strong text
  // alone, so a person reads one answer to "which rows will this act on".
  const filled =
    state.picked === true || (state.open === true && state.selecting !== true);
  const openUnfilled =
    !filled && state.open === true ? 'text-strong text-label' : '';
  const chosen =
    !filled && state.open !== true && state.selected === true
      ? 'bg-hover text-strong'
      : '';
  const drop = state.dropTarget === true ? 'ring-2 ring-inset ring-focus' : '';
  return rowClassName({
    layout: state.ownsTouchTarget !== true,
    selected: filled,
    className: [
      'group ui-sidebar-row',
      state.wrapOnPhone === true ? 'ui-drawer-row' : '',
      treeItemFocus,
      openUnfilled,
      chosen,
      drop,
    ]
      .filter((part) => part !== '')
      .join(' '),
  }).replace('ui-tree-row', '');
}

/**
 * The classes of a treeitem: the element of one row that takes the focus.
 *
 * The treeitem is the whole row with its indent, so its own box covers the
 * indent as well. It draws no outline of its own, and the row inside it draws
 * the one focus treatment instead, inward, so the outline sits on the fill a
 * person sees.
 */
export const treeItemClassName = 'group/item outline-none';

/** The one focus treatment of a row, shown while its treeitem has the focus. */
const treeItemFocus = 'group-focus-visible/item:focus-outline-inset';

/**
 * The disclosure column and the name control of one row.
 *
 * They share one group with no gap. The disclosure control keeps its full
 * pointer target, and the two icons use the free space inside that target as
 * their separation instead of adding the row gap as well.
 */
export const treeRowLeadingClassName = 'ui-sidebar-leading';

/**
 * The classes of the name control inside one tree row.
 *
 * The row decides the colour of the text, so the control inherits it and
 * states no colour of its own: a link in a browser paints itself until
 * something says otherwise. The control takes the inward focus outline,
 * because the tree is a box that scrolls and clips. It has no left padding,
 * so the disclosure target and the name do not add two spacing steps between
 * their icons.
 */
export const treeRowNameClassName =
  'ui-sidebar-name cursor-pointer truncate rounded-md border-0 bg-transparent text-left text-inherit no-underline';

/** The text of a name, which can take two lines where a finger uses the row. */
export const treeNameTextClassName =
  'min-w-0 max-w-full flex-1 truncate max-md:whitespace-normal max-md:wrap-anywhere coarse:whitespace-normal coarse:wrap-anywhere frame-drawer:whitespace-normal frame-drawer:wrap-anywhere coarse:max-md:line-clamp-2';

/** The indent comes from the shared role for every level. */
export function treeIndentCount(level: number): number {
  return Math.max(0, level - 1);
}
/** Treeitems keep the focus outline inside the row. */
export function treeIndentClassName(level: number): string {
  return level > 0 ? 'ui-sidebar-indent' : '';
}

export function sidebarTreeIndentCount(level: number): number {
  return Math.min(treeIndentCount(level), 3);
}

/** Small gaps keep sibling rows distinct without using extra list height. */
export const treeItemsClassName = 'ui-sidebar-tree-items list-none';

/**
 * The separation between the All notes row and the top of the folder tree.
 *
 * The All notes row sits outside the list that holds every folder, so the
 * spacing inside that list never reaches it. One step of the numeric scale
 * separates the two, which is the same step that separates an open folder
 * from its first row. It is space and not a divider: two rows separate by
 * space and by fill and never by a rule.
 */
export const treeListClassName = 'ui-sidebar-tree-items';

/**
 * The one line under the tree: a result, or the reason an action stopped,
 * such as a name that a rename refused.
 *
 * The line follows the last row, and a tree of many rows is longer than its
 * box, so the line stays at the foot of the box while the tree scrolls. A
 * person who renamed a row near the top of a long tree sees the reason, which
 * the second review of the merged branch found below the fold. It takes the
 * fill of the sidebar, so the rows that scroll under it do not show through,
 * and it sticks one step below the padding of the box, which is the foot of
 * the box itself, so no row shows under it either.
 */
export function treeMessageClassName(tone: 'status' | 'problem'): string {
  return `sticky bottom-0 z-10 bg-surface ui-sidebar-message text-secondary ${tone === 'problem' ? 'text-danger' : 'text-muted'}`;
}

/**
 * One icon action that sits on a row: the chevron and the row menu.
 *
 * A ghost control of the one recipe, square, and as small as a row allows on
 * a desktop while it keeps the 44 px touch target under the medium width.
 */
export const rowActionClassName = 'ui-sidebar-row-action';

/** The column that a row with no chevron keeps for one, so names line up. */
export const rowSpacerClassName = 'ui-sidebar-slot coarse:w-touch-target';

export const treeDisclosureSlotClassName = 'ui-sidebar-slot coarse:max-md:w-8!';
