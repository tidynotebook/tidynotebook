/**
 * The line break after a selection that new text replaces.
 *
 * When a selection starts at the start of a line and ends at the end of
 * another one, Firefox removes the elements of these lines and puts the new
 * text directly before the next line. CodeMirror then reads that the line
 * break after the selection is gone too, and the next line joins the new text.
 * New text replaces only the selection, so the break stays.
 */
import {
  Transaction,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/** The same input without the line break after the selection, or null. */
export function inputWithBreak(
  state: EditorState,
  from: number,
  to: number,
  text: string,
): TransactionSpec | null {
  const { main } = state.selection;
  const takesBreak =
    !main.empty &&
    from >= main.from &&
    from <= main.to &&
    to === main.to + 1 &&
    state.doc.lineAt(main.to).to === main.to;
  if (!takesBreak) return null;
  // The change starts after the letters that the old and the new text share.
  const shared = state.sliceDoc(main.from, from);
  return state.replaceSelection(shared + text);
}

export const breakAfterSelection: Extension = EditorView.inputHandler.of(
  (view, from, to, text, insert) => {
    const spec = inputWithBreak(view.state, from, to, text);
    if (spec === null || view.state.readOnly) return false;
    view.dispatch(spec, {
      userEvent: insert().annotation(Transaction.userEvent) ?? 'input.type',
      scrollIntoView: true,
    });
    return true;
  },
);
