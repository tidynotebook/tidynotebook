/**
 * The table that a person writes by hand.
 *
 * A table exists for the parser as soon as its delimiter row matches the
 * header, which is in the middle of that row: `| --- | -` is already a table
 * of two columns. The grid of `table-grid.ts` lets no caret stand on the
 * delimiter row, so it took the caret away from a person who still typed the
 * row, and the rest of the row and of the table went into the header.
 *
 * A table whose delimiter row a person types is therefore a draft: its pipes
 * and its delimiter row stay on the screen, and its text is plain text. The
 * draft ends when the caret leaves its lines, and the grid takes over then.
 * A draft takes the lines that follow each other without a blank line, and
 * the line of the caret below them, which is where the next row goes.
 */
import {
  StateField,
  type EditorState,
  type Text,
  type Transaction,
} from '@codemirror/state';

/** A line that can be a delimiter row, with at least one pipe. */
const delimiterLine = /^(?=.*\|)(?=.*-)[\s>]*[|:\-\s]+$/;

/** Whether a line holds nothing but white space and quote marks. */
const emptyLine = /^[\s>]*$/;

/** Whether the caret stands on a line of the draft that starts at `from`. */
function caretInDraft(doc: Text, from: number, caret: number): boolean {
  if (caret < from) return false;
  const last = doc.lineAt(caret).number;
  for (let number = doc.lineAt(from).number; number < last; number += 1)
    if (emptyLine.test(doc.line(number).text)) return false;
  return true;
}

/** The start of the header line of the draft after one transaction. */
function draftAfter(
  draft: number | null,
  transaction: Transaction,
): number | null {
  if (!transaction.docChanged && transaction.selection === undefined)
    return draft;
  const { newDoc: doc, newSelection, changes } = transaction;
  const { main } = newSelection;
  if (draft !== null) {
    const from = changes.mapPos(draft, -1);
    return main.empty && caretInDraft(doc, from, main.head)
      ? doc.lineAt(from).from
      : null;
  }
  if (!main.empty || !transaction.isUserEvent('input.type')) return null;
  const line = doc.lineAt(main.head);
  if (line.number === 1 || !delimiterLine.test(line.text)) return null;
  const header = doc.line(line.number - 1);
  if (!header.text.includes('|')) return null;
  // A body row can hold dashes alone. It has a delimiter row above it, and a
  // header has none.
  for (let number = header.number; number >= 1; number -= 1) {
    const text = doc.line(number).text;
    if (emptyLine.test(text)) break;
    if (delimiterLine.test(text)) return null;
  }
  return header.from;
}

/** The start of the header line of the table that a person writes now. */
export const tableDraft = StateField.define<number | null>({
  create: () => null,
  update: draftAfter,
});

/** Whether the table of the range from `from` to `to` is a draft. */
export function isTableDraft(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  const draft = state.field(tableDraft, false) ?? null;
  return draft !== null && draft <= to && state.doc.lineAt(from).from <= draft;
}
