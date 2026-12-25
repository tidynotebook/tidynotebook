/**
 * Repairs a table that is plain text because its dash line does not match its
 * header.
 *
 * Two people who change the columns of one table at the same time can leave
 * one dash cell too many or too few. No cell text is lost then, so a new dash
 * line makes the table again. Only a person starts this: the app does not
 * change a note by itself.
 */
import { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState, TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { editingTransaction } from './commands.ts';
import { tableAlignments } from './live-preview/delimiter-row.ts';
import { asOwnStep } from './move-by-one.ts';
import { delimiterRow } from './table-dashes.ts';

const parseBudget = 200;

/** Quote marks and spaces before the text of a line. */
const lineLead = /^[\s>]*/;
const dashLine = /^(?=.*\|)(?=.*-)[|:\-\s]+$/;

/** The text between the pipes of a row, without the pipes at its ends. */
function rowCells(row: string): readonly string[] {
  return row
    .replace(/\\./g, '--')
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|');
}

function paragraphAt(state: EditorState, pos: number): SyntaxNode | null {
  const line = state.doc.lineAt(pos);
  const tree = ensureSyntaxTree(state, line.to, parseBudget);
  let node = tree?.resolveInner(line.to, -1) ?? null;
  while (node !== null && node.name !== 'Paragraph') node = node.parent;
  return node;
}

/** The new dash line of the broken table at the cursor, or null. */
export function repairTableSpec(state: EditorState): TransactionSpec | null {
  if (state.readOnly) return null;
  const { doc, selection } = state;
  const paragraph = paragraphAt(state, selection.main.head);
  if (paragraph === null) return null;
  const last = doc.lineAt(selection.main.head).number;
  const end = Math.min(doc.lineAt(paragraph.to).number, last + 1);
  for (
    let number = doc.lineAt(paragraph.from).number + 1;
    number <= end;
    number += 1
  ) {
    const line = doc.line(number);
    const lead = lineLead.exec(line.text)?.[0].length ?? 0;
    const dashes = line.text.slice(lead);
    const header = doc.line(number - 1).text.replace(lineLead, '');
    if (!dashLine.test(dashes) || !header.includes('|')) continue;
    const widths = rowCells(header).map((cell) => Math.max(3, cell.length - 2));
    const { text } = delimiterRow(tableAlignments(dashes), widths, dashes);
    return { changes: { from: line.from + lead, to: line.to, insert: text } };
  }
  return null;
}

/** Repairs the table at the cursor as one undo step. */
export function repairTable(view: EditorView): boolean {
  const spec = view.composing ? null : repairTableSpec(view.state);
  if (spec === null) return false;
  asOwnStep(view.state, () =>
    view.dispatch(editingTransaction({ ...spec, userEvent: 'input' })),
  );
  view.focus();
  return true;
}
