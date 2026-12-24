/**
 * Moves what the caret stands in by one place: an item of a list, a row of a
 * table, or a line, a block or a section of the note.
 */
import type { EditorState, TransactionSpec } from '@codemirror/state';
import { blockMoveSpec, inPartOfList } from './block-move.ts';
import { markdownGrammarOn } from './grammar-gate.ts';
import { documentHistory } from './history-controls.ts';
import {
  inMovableListItem,
  moveListItemDownSpec,
  moveListItemUpSpec,
} from './list-move.ts';
import { tableContextAt } from './table-context.ts';
import { moveRowDownEdit, moveRowUpEdit, tableEditSpec } from './table-grid.ts';

/**
 * Whether the line move of CodeMirror applies: to some items of a list, and to
 * a note over a limit of the Markdown grammar, which has no blocks.
 */
export function keepsLineMove(state: EditorState): boolean {
  return (
    !markdownGrammarOn(state) ||
    (!inMovableListItem(state) && inPartOfList(state))
  );
}

/** Runs a move as an undo step of its own, apart from the text typed near it. */
export function asOwnStep(state: EditorState, move: () => void): void {
  const steps = state.facet(documentHistory);
  steps?.closeStep();
  move();
  steps?.closeStep();
}

export function moveByOneSpec(
  state: EditorState,
  up: boolean,
): TransactionSpec | null {
  if (inMovableListItem(state))
    return up ? moveListItemUpSpec(state) : moveListItemDownSpec(state);
  const table = tableContextAt(state, state.selection.main.head);
  if (!table.bodyRow) return blockMoveSpec(state, up);
  // The header row stays first, so a body row moves among the body rows.
  const isAtEdge = up ? table.row === 1 : table.row === table.rows - 1;
  return isAtEdge
    ? null
    : tableEditSpec(state, up ? moveRowUpEdit : moveRowDownEdit);
}
