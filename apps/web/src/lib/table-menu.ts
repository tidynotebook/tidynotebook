/**
 * The actions on the rows and the columns of a table, in one list.
 *
 * The handle of a row and the handle of a column open a menu of these
 * actions, and the command palette offers the same list while the caret is in a
 * table, so a person meets one action with one name by two roads. Each action is a
 * format action of `@tidynotebook/editor`, so the menu and the palette run the one
 * edit of the table model.
 *
 * This module is pure, so a unit test holds the list, the menu of each handle
 * and what a cell allows.
 */
import {
  formatActionApplies,
  formatActionOf,
  type FormatContext,
  type TableActionId,
} from '@tidynotebook/editor';
import type { ActionIconName } from './palette-items.ts';

/** Which handle a menu belongs to. */
export type TableMenuKind = 'row' | 'column';

/** One action of the list, with its glyph and its place in a menu. */
export type TableActionRow = {
  readonly id: TableActionId;
  readonly icon: ActionIconName;
  /** The menu that holds the action, or `table` for the menus of both. */
  readonly kind: TableMenuKind | 'table';
  /** The group of the menu: rows of one group stand together. */
  readonly group: 'insert' | 'move' | 'sort' | 'align' | 'delete';
};

/**
 * Every table action, in the order the menus and the palette show them. A
 * phone shows about seven rows without a scroll, so the sort is not below that.
 */
export const tableActionRows: readonly TableActionRow[] = [
  {
    id: 'table-row-above',
    icon: 'table-add-row',
    kind: 'row',
    group: 'insert',
  },
  {
    id: 'table-row-below',
    icon: 'table-add-row',
    kind: 'row',
    group: 'insert',
  },
  {
    id: 'table-column-left',
    icon: 'table-add-column',
    kind: 'column',
    group: 'insert',
  },
  {
    id: 'table-column-right',
    icon: 'table-add-column',
    kind: 'column',
    group: 'insert',
  },
  {
    id: 'table-move-row-up',
    icon: 'move-up',
    kind: 'row',
    group: 'move',
  },
  {
    id: 'table-move-row-down',
    icon: 'move-down',
    kind: 'row',
    group: 'move',
  },
  {
    id: 'table-move-column-left',
    icon: 'move-left',
    kind: 'column',
    group: 'move',
  },
  {
    id: 'table-move-column-right',
    icon: 'move-right',
    kind: 'column',
    group: 'move',
  },
  {
    id: 'table-sort-ascending',
    icon: 'sort',
    kind: 'column',
    group: 'sort',
  },
  {
    id: 'table-sort-descending',
    icon: 'sort',
    kind: 'column',
    group: 'sort',
  },
  {
    id: 'table-align-left',
    icon: 'align-left',
    kind: 'column',
    group: 'align',
  },
  {
    id: 'table-align-center',
    icon: 'align-center',
    kind: 'column',
    group: 'align',
  },
  {
    id: 'table-align-right',
    icon: 'align-right',
    kind: 'column',
    group: 'align',
  },
  {
    id: 'table-delete-row',
    icon: 'table-remove-row',
    kind: 'row',
    group: 'delete',
  },
  {
    id: 'table-delete-column',
    icon: 'table-remove-column',
    kind: 'column',
    group: 'delete',
  },
  {
    id: 'table-delete',
    icon: 'table-remove',
    kind: 'table',
    group: 'delete',
  },
];

/** The alignment that one alignment action sets. */
const alignOf: Readonly<
  Partial<Record<TableActionId, FormatContext['align']>>
> = {
  'table-align-left': 'left',
  'table-align-center': 'center',
  'table-align-right': 'right',
};

/** One row of the menu of a handle, before a screen gives it a glyph. */
export type TableMenuEntry = {
  readonly id: TableActionId;
  readonly label: string;
  readonly icon: ActionIconName;
  readonly group: TableActionRow['group'];
  /** True for the alignment the column has now. */
  readonly current: boolean;
  /** True for an action that removes a row, a column or the table. */
  readonly danger: boolean;
};

/**
 * The rows of the menu of one handle, for the cell it names.
 *
 * An action that the cell does not allow is absent: the header row takes no
 * row above it, never moves and is never deleted, a row or a column at an end
 * does not move past it, and the last column is never deleted. Delete table
 * is in the menu of every handle, because it acts on the table and not on the
 * row or the column.
 */
export function tableMenuEntries(
  kind: TableMenuKind,
  context: FormatContext,
): readonly TableMenuEntry[] {
  return tableActionRows
    .filter((row) => row.kind === kind || row.kind === 'table')
    .filter((row) => formatActionApplies(formatActionOf(row.id), context))
    .map((row) => ({
      id: row.id,
      label: formatActionOf(row.id).label,
      icon: row.icon,
      group: row.group,
      current:
        alignOf[row.id] !== undefined && alignOf[row.id] === context.align,
      danger: row.group === 'delete',
    }));
}
