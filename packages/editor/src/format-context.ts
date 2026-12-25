/**
 * Where the caret of a state stands, for the formatting row.
 *
 * The row, the palette and the menu of a table handle read one context to
 * decide which action applies: the table of the caret and the places that the
 * list item or the block of the caret can move to.
 */
import type { EditorState } from '@codemirror/state';
import {
  outsideTable,
  tableContextAt,
  type TableContext,
} from './table-context.ts';
import { canMoveBlock } from './block-move.ts';
import {
  inMovableListItem,
  listMoveContextOf,
  outsideListItem,
  type ListMoveContext,
} from './list-move.ts';
import {
  listDepthContextOf,
  outsideListDepth,
  type ListDepthContext,
} from './list-depth.ts';

/** Where the caret stands: its table, and where its item or block can go. */
export type FormatContext = TableContext & ListMoveContext & ListDepthContext;

/** The format context of a caret in plain text. */
export const plainTextContext: FormatContext = {
  ...outsideTable,
  ...outsideListItem,
  ...outsideListDepth,
};

/**
 * The format context of the cell at `pos`, for the menu of a table handle,
 * which acts on its cell and never on a list item.
 */
export function cellFormatContext(
  state: EditorState,
  pos: number,
): FormatContext {
  return {
    ...tableContextAt(state, pos),
    ...outsideListItem,
    ...outsideListDepth,
  };
}

/** The format context of the caret of one state. */
export function formatContextOf(state: EditorState): FormatContext {
  const table = tableContextAt(state, state.selection.main.head);
  // A row of a table has its own two tools, and its header is the whole table.
  if (table.bodyRow)
    return { ...table, ...outsideListItem, ...outsideListDepth };
  return {
    ...table,
    ...listDepthContextOf(state),
    ...(inMovableListItem(state)
      ? listMoveContextOf(state)
      : {
          itemUp: canMoveBlock(state, true),
          itemDown: canMoveBlock(state, false),
        }),
  };
}

/** Whether two format contexts state the same place. */
export function sameFormatContext(
  left: FormatContext,
  right: FormatContext,
): boolean {
  return (
    left.table === right.table &&
    left.bodyRow === right.bodyRow &&
    left.row === right.row &&
    left.rows === right.rows &&
    left.column === right.column &&
    left.columns === right.columns &&
    left.align === right.align &&
    left.itemUp === right.itemUp &&
    left.itemDown === right.itemDown &&
    left.itemIn === right.itemIn &&
    left.itemOut === right.itemOut
  );
}
