/**
 * New text in place of a selection of more lines or of more table cells.
 *
 * The browser writes the text into the page first, and CodeMirror reads the
 * result back. Over the edge of a line or a cell, browsers also change text
 * that is not selected: Chromium moves the rest of a table into one cell, and
 * Firefox takes the line break after the selection. When a selection starts at a
 * table, Chromium and WebKit write beside the hidden mark of its first cell. The
 * mark then stays, or the new text stays selected and the next letter replaces
 * it. The new text is known from the event before the change, so it replaces the
 * selection and nothing else.
 */
import {
  Transaction,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

/**
 * Removes the selected text of more cells in one row, or null for another
 * selection.
 *
 * An input method writes its text in steps, and the page cannot refuse them. So
 * the selection goes before the first step. CodeMirror does the same for a
 * selection of more lines.
 */
export function cellsBeforeComposition(
  state: EditorState,
): TransactionSpec | null {
  const { main, ranges } = state.selection;
  if (state.readOnly || state.doc.lineAt(main.from).to < main.to) return null;
  if (!state.sliceDoc(main.from, main.to).includes('|')) return null;
  return {
    changes: ranges.map(({ from, to }) => ({ from, to })),
    userEvent: 'input',
  };
}

/** The text that the browser is about to write, or null for another edit. */
const writtenText = ViewPlugin.define(
  (): { text: string | null } => ({ text: null }),
  {
    eventObservers: {
      beforeinput({ inputType, data }) {
        const writes =
          inputType === 'insertText' || inputType === 'insertCompositionText';
        this.text = writes ? data : null;
      },
      compositionstart(_event, view) {
        const spec = view.composing ? null : cellsBeforeComposition(view.state);
        if (spec !== null) view.dispatch(spec);
      },
    },
  },
);

/**
 * The selection replaced by the text, when the change that the page shows goes
 * past the selection or the selection has a mark of a table. Null when the
 * change can stay as it is.
 */
export function selectionInput(
  state: EditorState,
  change: { readonly from: number; readonly to: number },
  text: string | null,
): TransactionSpec | null {
  const { main } = state.selection;
  if (text === null || main.empty) return null;
  const selected = state.sliceDoc(main.from, main.to);
  if (selected.includes('|')) return state.replaceSelection(text);
  if (change.from >= main.from && change.to <= main.to) return null;
  // An input method can also write a full word again around a selection in it.
  if (!selected.includes('\n')) return null;
  return state.replaceSelection(text);
}

export const selectionInputs: Extension = [
  writtenText,
  EditorView.inputHandler.of((view, from, to, _text, insert) => {
    const { state } = view;
    const text = view.plugin(writtenText)?.text ?? null;
    const spec = selectionInput(state, { from, to }, text);
    if (spec === null || state.readOnly) return false;
    const userEvent = insert().annotation(Transaction.userEvent);
    // Later steps of an input method replace its own text, not the selection.
    if (userEvent === 'input.type.compose') return false;
    view.dispatch(spec, {
      userEvent: userEvent ?? 'input.type',
      scrollIntoView: true,
    });
    return true;
  }),
];
