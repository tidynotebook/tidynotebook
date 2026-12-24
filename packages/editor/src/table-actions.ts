/** The actions on the rows and the columns of a table, with their edits. */
import type { EditorState, TransactionSpec } from '@codemirror/state';
import {
  addColumnEdit,
  addRowEdit,
  alignColumnEdit,
  deleteTableSpec,
  insertColumnLeftEdit,
  insertRowAboveEdit,
  moveColumnLeftEdit,
  moveColumnRightEdit,
  moveRowDownEdit,
  moveRowUpEdit,
  removeColumnEdit,
  removeRowEdit,
  tableEditSpec,
  type TableEdit,
} from './table-grid.ts';
import { sortRowsSpec } from './table-sort.ts';

/** Every action on the rows and the columns of a table. */
export type TableActionId =
  | 'table-row-above'
  | 'table-row-below'
  | 'table-column-left'
  | 'table-column-right'
  | 'table-move-row-up'
  | 'table-move-row-down'
  | 'table-move-column-left'
  | 'table-move-column-right'
  | 'table-delete-row'
  | 'table-delete-column'
  | 'table-delete'
  | 'table-align-left'
  | 'table-align-center'
  | 'table-align-right'
  | 'table-sort-ascending'
  | 'table-sort-descending';

/** The transaction of one table action at `pos`, or at the caret. */
type TableActionSpec = (
  state: EditorState,
  pos?: number,
) => TransactionSpec | null;

/** The transaction of one edit of the grid of a table. */
function gridEdit(edit: TableEdit): TableActionSpec {
  return (state, pos) => tableEditSpec(state, edit, pos);
}

/**
 * The edit of each table action, and its name.
 *
 * The command palette runs one at the caret, and the menu of a row or a
 * column runs one at the cell of its handle, so both run one edit of
 * `table-grid.ts`.
 */
export const tableActionRows: readonly {
  readonly id: TableActionId;
  readonly label: string;
  readonly spec: TableActionSpec;
}[] = [
  {
    id: 'table-row-above',
    label: 'Insert row above',
    spec: gridEdit(insertRowAboveEdit),
  },
  {
    id: 'table-row-below',
    label: 'Insert row below',
    spec: gridEdit(addRowEdit),
  },
  {
    id: 'table-column-left',
    label: 'Insert column left',
    spec: gridEdit(insertColumnLeftEdit),
  },
  {
    id: 'table-column-right',
    label: 'Insert column right',
    spec: gridEdit(addColumnEdit),
  },
  {
    id: 'table-move-row-up',
    label: 'Move row up',
    spec: gridEdit(moveRowUpEdit),
  },
  {
    id: 'table-move-row-down',
    label: 'Move row down',
    spec: gridEdit(moveRowDownEdit),
  },
  {
    id: 'table-move-column-left',
    label: 'Move column left',
    spec: gridEdit(moveColumnLeftEdit),
  },
  {
    id: 'table-move-column-right',
    label: 'Move column right',
    spec: gridEdit(moveColumnRightEdit),
  },
  {
    id: 'table-delete-row',
    label: 'Delete row',
    spec: gridEdit(removeRowEdit),
  },
  {
    id: 'table-delete-column',
    label: 'Delete column',
    spec: gridEdit(removeColumnEdit),
  },
  { id: 'table-delete', label: 'Delete table', spec: deleteTableSpec },
  {
    id: 'table-align-left',
    label: 'Align left',
    spec: gridEdit(alignColumnEdit('left')),
  },
  {
    id: 'table-align-center',
    label: 'Align center',
    spec: gridEdit(alignColumnEdit('center')),
  },
  {
    id: 'table-align-right',
    label: 'Align right',
    spec: gridEdit(alignColumnEdit('right')),
  },
  {
    id: 'table-sort-ascending',
    label: 'Sort A to Z',
    spec: (state, pos) => sortRowsSpec(state, 'ascending', pos),
  },
  {
    id: 'table-sort-descending',
    label: 'Sort Z to A',
    spec: (state, pos) => sortRowsSpec(state, 'descending', pos),
  },
];
