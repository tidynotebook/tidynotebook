/**
 * The keys that go to the start or the end of a line, in a row of a table.
 *
 * The caret rule of `table-grid.ts` reads a move out of the last cell of a row
 * as a step into the next row, as the arrow keys make it. It sees only the two
 * places, so it cannot tell End from an arrow key. These bindings take the key
 * when the caret is at that edge of the row already, and the caret stays.
 */
import type { EditorState } from '@codemirror/state';
import { keymap, type Command, type KeyBinding } from '@codemirror/view';
import { tableAt } from './table-grid.ts';

/** Whether the caret stands at the start or the end of the text of its row. */
export function atRowEdge(state: EditorState, edge: 'start' | 'end'): boolean {
  const { empty, head } = state.selection.main;
  if (!empty || state.selection.ranges.length > 1) return false;
  const row = tableAt(state, head)?.rows.find(
    ({ from, to }) => from <= head && head <= to,
  );
  return edge === 'start'
    ? row?.cells[0]?.textFrom === head
    : row?.cells.at(-1)?.textTo === head;
}

const staysAt =
  (edge: 'start' | 'end'): Command =>
  ({ state }) =>
    atRowEdge(state, edge);

/** The keys of CodeMirror that go to an edge of the line. */
export const tableLineBindings: readonly KeyBinding[] = [
  { key: 'Home', run: staysAt('start') },
  { mac: 'Cmd-ArrowLeft', run: staysAt('start') },
  { mac: 'Ctrl-a', run: staysAt('start') },
  { key: 'End', run: staysAt('end') },
  { mac: 'Cmd-ArrowRight', run: staysAt('end') },
  { mac: 'Ctrl-e', run: staysAt('end') },
];

export const tableLineKeys = keymap.of(tableLineBindings);
