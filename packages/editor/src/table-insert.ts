/**
 * The commands that make a table and that leave one with the keyboard.
 */
import { syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  type EditorState,
  type Line,
  type TransactionSpec,
} from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { mathBlockNode } from './math-syntax.ts';
import { tableAt, writeTable } from './table-grid.ts';

/** The header cells of a new table, until the person names them. */
export const tableHeaderPlaceholders = ['Column 1', 'Column 2'] as const;

/** The text of one table cell: one line, with its pipes escaped. */
function tableCellText(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim().replaceAll('|', '\\|');
}

/**
 * Whether the line that starts at `pos` stands in a fenced code block or in
 * display math. A block with no closing line runs to the end of the note.
 */
function startsInCodeOrMath(state: EditorState, pos: number): boolean {
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, -1);
    node !== null;
    node = node.parent
  )
    if (
      (node.name === 'FencedCode' || node.name === mathBlockNode) &&
      node.from < pos &&
      node.to >= pos
    )
      return true;
  return false;
}

/**
 * Inserts the smallest useful GFM table: a header row, the delimiter row and
 * one empty body row of two columns.
 *
 * `writeTable` of `table-grid.ts` writes it, the writer every table command
 * uses, so a new table and an edited one have one shape. The table stands on
 * lines of its own with a blank line on each side, because a line of text
 * next to a table row joins the table. A table at the end of the note gets a
 * blank line and an empty line after it, so the caret has a line to leave the
 * grid for. Selected text becomes the first header cell. The first
 * placeholder header cell is then selected, so the next key names the column.
 *
 * The command acts on the main selection. Inside a fenced code block and
 * inside a table it declines, because the table would be code or a broken
 * row there.
 */
export function tableSpec(state: EditorState): TransactionSpec | null {
  const range = state.selection.main;
  const startLine = state.doc.lineAt(range.from);
  const endLine = state.doc.lineAt(range.to);
  if (startsInCodeOrMath(state, startLine.from)) return null;
  if (tableAt(state, range.from) !== null || tableAt(state, range.to) !== null)
    return null;
  const selected = tableCellText(state.doc.sliceString(range.from, range.to));
  const written = writeTable({
    lead: '',
    alignments: [null, null],
    header:
      selected === ''
        ? tableHeaderPlaceholders
        : [selected, tableHeaderPlaceholders[1]],
    body: [['', '']],
  });

  const textBefore = state.doc.sliceString(startLine.from, range.from);
  const textAfter = state.doc.sliceString(range.to, endLine.to);
  // The white space between the table and the text beside it goes, so no
  // line keeps a trailing space and no row starts with an indent.
  const from = startLine.from + textBefore.trimEnd().length;
  const to = endLine.to - textAfter.trimStart().length;
  const lineAbove =
    startLine.number > 1 ? state.doc.line(startLine.number - 1).text : '';
  const lastLine = endLine.number === state.doc.lines;
  const lineBelow = lastLine ? '' : state.doc.line(endLine.number + 1).text;
  const before =
    textBefore.trim() !== '' ? '\n\n' : lineAbove.trim() !== '' ? '\n' : '';
  const after =
    textAfter.trim() !== '' || lastLine
      ? '\n\n'
      : lineBelow.trim() !== ''
        ? '\n'
        : '';

  const cell = written.cell({ row: 0, column: selected === '' ? 0 : 1 });
  const start = from + before.length;
  return {
    changes: { from, to, insert: `${before}${written.text}${after}` },
    selection: EditorSelection.range(start + cell.from, start + cell.to),
  };
}

/**
 * Opens a line under a table that ends the note, for Arrow Down.
 *
 * The caret stays in the cells of a table, so a table at the end of the note
 * left no line to move to. A blank line ends the table in GFM, so the new
 * line comes after one. Anywhere else the command declines and the arrow
 * moves the caret as it always does.
 */
export function leaveTableBelowSpec(
  state: EditorState,
): TransactionSpec | null {
  const range = state.selection.main;
  if (!range.empty) return null;
  const table = tableAt(state, range.head);
  if (table === null || table.to !== state.doc.length) return null;
  if (state.doc.lineAt(range.head).number !== state.doc.lineAt(table.to).number)
    return null;
  return {
    changes: { from: table.to, insert: '\n\n' },
    selection: EditorSelection.cursor(table.to + 2),
  };
}

/**
 * Leaves a table with Enter on an empty last row, as an empty item ends a
 * list.
 *
 * The empty row goes, and the caret stands on a line of its own under the
 * table, with a blank line on each side so that no text joins the table. The
 * only body row of a table stays, because the table is new and still empty.
 */
export function leaveTableSpec(state: EditorState): TransactionSpec | null {
  const range = state.selection.main;
  if (state.selection.ranges.length !== 1 || !range.empty) return null;
  const table = tableAt(state, range.head);
  const row = table?.rows.at(-1);
  if (table === null || row?.kind !== 'body') return null;
  if (range.head < row.lineFrom) return null;
  if (row.cells.some((cell) => cell.textTo > cell.textFrom)) return null;
  const only = table.rows.filter(({ kind }) => kind === 'body').length === 1;
  const from = only ? table.to : row.lineFrom - 1;
  const lead = state.doc.sliceString(row.lineFrom, row.from);
  const start = `\n${lead.trimEnd()}\n${lead}`;
  const last = state.doc.lineAt(table.to).number;
  const lineBelow = (count: number): Line | null =>
    last + count <= state.doc.lines ? state.doc.line(last + count) : null;
  const blank = lead === '' ? lineBelow(1) : null;
  const next = lineBelow(2);
  // The caret takes the place of the blank lines that stand there already.
  const takes = blank?.text.trim() === '';
  const to = !takes ? table.to : next?.text.trim() === '' ? next.to : blank.to;
  const after = takes && next !== null && next.text.trim() !== '' ? '\n' : '';
  return {
    changes: { from, to, insert: `${start}${after}` },
    selection: EditorSelection.cursor(from + start.length),
    filter: false,
  };
}
