import type { EditorState } from '@codemirror/state';
import type { ColumnAlign } from './live-preview/delimiter-row.ts';
import { cellAt, inTableCell, tableAt, tableData } from './table-grid.ts';

/**
 * Where the caret of a state stands in a table, for the formatting row.
 *
 * `table` is true in a cell. `bodyRow` is true in a row that can be removed,
 * which the header is not, and `columns` counts the columns of the table, so
 * the last one is never offered for removal.
 */
export type TableContext = {
  readonly table: boolean;
  readonly bodyRow: boolean;
  /** The row of the cell, where 0 is the header, and the count of rows. */
  readonly row: number;
  readonly rows: number;
  /** The column of the cell, and the count of columns. */
  readonly column: number;
  readonly columns: number;
  /** The alignment of the column, which a menu marks as the one in force. */
  readonly align: ColumnAlign;
};

/** The table context of a caret outside every table. */
export const outsideTable: TableContext = {
  table: false,
  bodyRow: false,
  row: 0,
  rows: 0,
  column: 0,
  columns: 0,
  align: null,
};

/** The table context of one position of a state. */
export function tableContextAt(state: EditorState, pos: number): TableContext {
  if (!inTableCell(state, pos)) return outsideTable;
  const table = tableAt(state, pos);
  const cell = table === null ? null : cellAt(table, pos);
  if (table === null || cell === null) return outsideTable;
  const data = tableData(state, table);
  return {
    table: true,
    bodyRow: cell.row > 0,
    row: cell.row,
    rows: data.body.length + 1,
    column: cell.column,
    columns: data.alignments.length,
    align: data.alignments[cell.column] ?? null,
  };
}
