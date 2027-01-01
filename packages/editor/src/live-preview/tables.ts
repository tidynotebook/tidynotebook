import { Decoration, Direction } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';
import type { DrawNode, NodeDrawers, PreviewCanvas } from './canvas.ts';
import { cellMark } from './cells.ts';
import { isTableDraft } from '../table-draft.ts';
import { hasRightToLeft, startsRightToLeft } from '../text-direction.ts';
import { tableAlignments, type ColumnAlign } from './delimiter-row.ts';

/** The hidden separator between two cells of a table row, as a cell. */
const tableGap = cellMark(['cm-np-table-gap']);

/**
 * Marks one whole cell of a table row, with the alignment of its column.
 *
 * The range runs from one separator to the next, so it holds the padding
 * spaces of the cell as well as its text. A row therefore has no text
 * outside a cell, which is what lets the columns line up.
 */
function tableCellMark(
  draw: PreviewCanvas,
  from: number,
  to: number,
  header: boolean,
  column: number,
  align: ColumnAlign,
): void {
  // The cell that holds the caret carries the mark of the active cell, as
  // a spreadsheet marks it, so a person sees which cell the next key
  // writes into.
  const active = draw.holdsCaret(from, to);
  // The text of the other cells is no reason to turn the text of this one.
  const isMixed = hasRightToLeft(draw.doc.lineAt(from).text);
  const isRightToLeft = isMixed && startsRightToLeft(draw.state, { from, to });
  // The cell is inclusive (`cellMark`), so the hidden padding at its start
  // and at its end lands inside it.
  if (to > from)
    draw.addCell(
      cellMark(
        [
          header ? 'cm-np-table-head' : 'cm-np-table-cell',
          align === null ? '' : `cm-np-align-${align}`,
          active ? 'cm-np-table-active' : '',
        ],
        {
          style: `grid-column: ${String(column + 2)}; grid-row: 1`,
          ...(isRightToLeft ? { dir: 'rtl' } : {}),
        },
        isMixed ? (isRightToLeft ? Direction.RTL : Direction.LTR) : undefined,
      ).range(from, to),
    );
  tablePaddingHide(draw, from, to);
}

/**
 * Hides the padding of one cell, so a column is as wide as its text and not
 * as wide as the spaces the writer pads it with.
 *
 * The caret never stands in the padding, so this changes what a person sees and
 * not where the caret goes. The spaces between the text and an empty caret stay
 * on the screen: a space that a person just typed at the end of a cell is
 * padding until the next letter, and it must not vanish under the caret. An
 * empty cell keeps one space after the place of its caret, so it keeps a line
 * box and its row keeps its height.
 */
function tablePaddingHide(draw: PreviewCanvas, from: number, to: number): void {
  const text = draw.doc.sliceString(from, to);
  const trimmed = text.trim();
  const caret =
    draw.selection.from === draw.selection.to ? draw.selection.from : -1;
  if (trimmed === '') {
    if (to - from < 2) return;
    draw.hide(from, from + 1);
    const kept = caret > from + 1 && caret <= to ? caret : from + 2;
    draw.hide(kept, to);
    return;
  }
  const textFrom = from + (text.length - text.trimStart().length);
  const textTo = textFrom + trimmed.length;
  draw.hide(from, textFrom);
  draw.hide(caret > textTo && caret <= to ? caret : textTo, to);
}

/**
 * Marks what stands between the start of a line and the start of its row.
 *
 * A row of a table is a `display: table-row` box, and CSS gives such a box
 * no margin and no padding, so a table inside a list item or inside a quote
 * has no way to carry its inset. This one leading cell carries it: the
 * spaces of a list item keep their own width inside it, and the class below
 * adds the step of each quote level. Every row of the table gets one, so the
 * columns still line up.
 *
 * A table at the left edge of the note has nothing before its row, so it
 * gets no leading cell and nothing changes for it.
 */
function tableLeadMark(
  draw: PreviewCanvas,
  rowFrom: number,
  quoted: number,
): void {
  const start = draw.doc.lineAt(rowFrom).from;
  if (rowFrom > start)
    draw.addCell(
      cellMark([
        'cm-np-table-lead',
        quoted > 0 ? `cm-np-table-quoted-${String(Math.min(quoted, 4))}` : '',
      ]).range(start, rowFrom),
    );
}

/** Draws the frame of one table, and answers how its columns align. */
function drawTable(
  draw: PreviewCanvas,
  node: SyntaxNodeRef,
): readonly ColumnAlign[] {
  const table = node.node;
  let rows = 0;
  let columns = 0;
  let alignments: readonly ColumnAlign[] = [];
  for (
    let child = table.firstChild;
    child !== null;
    child = child.nextSibling
  ) {
    if (child.name === 'TableHeader') {
      rows += 1;
      columns = child.getChildren('TableCell').length;
    } else if (child.name === 'TableRow') {
      rows += 1;
    } else if (child.name === 'TableDelimiter') {
      alignments = tableAlignments(draw.doc.sliceString(child.from, child.to));
      draw.lineClass(child.from, child.to, 'cm-np-table-align');
    }
  }
  draw.report({ kind: 'table', rows, columns });
  draw.lineClass(node.from, node.to, 'cm-np-table-line');
  return alignments;
}

function drawTableRow(
  draw: PreviewCanvas,
  node: SyntaxNodeRef,
  alignments: readonly ColumnAlign[],
): boolean {
  const header = node.name === 'TableHeader';
  // A table is a grid over its text. A separator never shows: the cells draw
  // the outline of the table, and the caret never stands on a separator, so
  // nothing asks for it.
  tableLeadMark(draw, node.from, draw.depthOf('Blockquote'));
  let column = 0;
  let at = node.from;
  for (
    let child = node.node.firstChild;
    child !== null;
    child = child.nextSibling
  ) {
    if (child.name !== 'TableDelimiter') continue;
    if (child.from > at) {
      if (column < alignments.length)
        tableCellMark(
          draw,
          at,
          child.from,
          header,
          column,
          alignments[column] ?? null,
        );
      else draw.hide(at, child.from);
      column += 1;
    } else if (at > node.from) {
      // A cell with no source text still needs a box. Its closing pipe
      // supplies the range, while the pipe itself stays hidden.
      if (column < alignments.length)
        tableCellMark(
          draw,
          child.from,
          child.to,
          header,
          column,
          alignments[column] ?? null,
        );
      draw.hide(child.from, child.to);
      column += 1;
      at = child.to;
      continue;
    }
    draw.addCell(tableGap.range(child.from, child.to));
    draw.hide(child.from, child.to);
    at = child.to;
  }
  if (node.to > at) {
    if (column < alignments.length)
      tableCellMark(
        draw,
        at,
        node.to,
        header,
        column,
        alignments[column] ?? null,
      );
    else draw.hide(at, node.to);
    column += 1;
  }
  // Missing trailing cells keep the remaining area of the row outlined.
  if (column < alignments.length)
    draw.add(
      Decoration.line({
        attributes: {
          style: `--notes-table-tail-content: ''; --notes-table-tail: ${String(column + 2)}`,
        },
      }).range(draw.doc.lineAt(node.from).from),
    );
  return true;
}

export const tableNodes = (draw: PreviewCanvas): NodeDrawers => {
  /** The columns of the table that the walk is in. */
  let alignments: readonly ColumnAlign[] = [];
  let draft = false;
  const row: DrawNode = (node) => draft || drawTableRow(draw, node, alignments);
  return {
    Table: (node) => {
      draft = isTableDraft(draw.state, node.from, node.to);
      if (!draft) alignments = drawTable(draw, node);
      return true;
    },
    TableHeader: row,
    TableRow: row,
    // The backslash only says that the next character is text, such as a pipe
    // in a cell. A draft table shows its source.
    Escape: (node, parent) => {
      const isInDraft = draft && parent === 'TableCell';
      if (isInDraft) return false;
      if (draw.showsMarks(node.node)) draw.dim(node.from, node.from + 1);
      else draw.hide(node.from, node.from + 1);
      return false;
    },
    TableDelimiter: (node, parent) => {
      // A separator inside a row is hidden by the row itself. Only the
      // delimiter row of the table reaches this point, and the parser reports
      // it as one node. The columns already state its alignment, and the
      // caret never stands on it, so the row never shows. Its line closes to
      // nothing, because an empty row still holds one line box.
      if (draft) draw.dim(node.from, node.to);
      if (draft || parent !== 'Table') return false;
      draw.hide(node.from, node.to);
      draw.lineClass(node.from, node.to, 'cm-np-table-closed');
      return false;
    },
  };
};
