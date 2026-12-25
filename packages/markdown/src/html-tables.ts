/** Makes the tables of an HTML page fit the tables of Markdown. */
import type { Element, Root } from 'hast';
import { SKIP, visit } from 'unist-util-visit';
import { elementOf, isBlock, isElement, textIn } from './html-tree.ts';
import { MarkdownLimitError, markdownLimits } from './limits.ts';

const maxSpan = 1000;

function rowsOf(table: Element): readonly (readonly Element[])[] {
  return table.children
    .flatMap((part) =>
      isElement(part, /^t(?:head|body|foot)$/) ? part.children : [part],
    )
    .filter((row) => isElement(row, /^tr$/))
    .map((row) => row.children.filter((cell) => isElement(cell, /^t[dh]$/)));
}

function spanOf(cell: Element, name: 'colSpan' | 'rowSpan'): number {
  const span = Math.trunc(Number(cell.properties[name] ?? 1));
  return span > 1 ? Math.min(span, maxSpan) : 1;
}

/** The most cells of one row, with the cells that reach in from above. */
function widthOf(rows: readonly (readonly Element[])[]): number {
  const fromAbove = new Map<number, number>();
  let width = 0;
  for (const [index, cells] of rows.entries()) {
    let own = fromAbove.get(index) ?? 0;
    for (const cell of cells) {
      const columns = spanOf(cell, 'colSpan');
      own += columns;
      for (let below = spanOf(cell, 'rowSpan') - 1; below > 0; below -= 1)
        fromAbove.set(
          index + below,
          (fromAbove.get(index + below) ?? 0) + columns,
        );
    }
    width = Math.max(width, own);
  }
  return width;
}

/** A few bytes of HTML can ask for a table that fills the memory. */
function limitCells(rows: readonly (readonly Element[])[]): void {
  const { maxTableCells } = markdownLimits;
  const cells = rows.flat();
  let filled = 0;
  for (const cell of cells) {
    const { colSpan: _, rowSpan: __, ...rest } = cell.properties;
    const colSpan = spanOf(cell, 'colSpan');
    const rowSpan = spanOf(cell, 'rowSpan');
    cell.properties = { ...rest, colSpan, rowSpan };
    filled += colSpan * rowSpan;
  }
  if (filled > maxTableCells)
    for (const cell of cells)
      cell.properties = { ...cell.properties, colSpan: 1, rowSpan: 1 };
  const all = rows.length * widthOf(rows);
  if (all > maxTableCells)
    throw new MarkdownLimitError('table-cells', maxTableCells, all);
}

/** A cell is one line, so the lines in it need a space between them. */
function joinCell(cell: Element): void {
  visit(cell, 'element', (inner) => {
    if (inner === cell) return undefined;
    if (inner.tagName === 'pre') {
      const value = textIn(inner).trim().replace(/\s+/g, ' ');
      inner.tagName = 'code';
      inner.children = [{ type: 'text', value }];
      return SKIP;
    }
    if (inner.properties['type'] === 'checkbox') {
      const value = inner.properties['checked'] ? '[x] ' : '[ ] ';
      inner.tagName = 'span';
      inner.children = [{ type: 'text', value }];
    } else if (inner.tagName === 'br' || isBlock(inner)) {
      inner.tagName = 'span';
      inner.children.unshift({ type: 'text', value: ' ' });
      inner.children.push({ type: 'text', value: ' ' });
    }
    return undefined;
  });
}

export function tidyTables(page: Root): void {
  visit(page, 'element', (element) => {
    if (element.tagName !== 'table') return;
    const caption = element.children.find((part) =>
      isElement(part, /^caption$/),
    );
    if (isElement(caption)) {
      const table = elementOf(
        'table',
        element.children.filter((part) => part !== caption),
        element.properties,
      );
      element.tagName = 'div';
      element.properties = {};
      element.children = [elementOf('div', caption.children), table];
      return;
    }
    const rows = rowsOf(element);
    limitCells(rows);
    // Markdown has no table without a head.
    const [first = []] = rows;
    if (!first.some(({ tagName }) => tagName === 'th'))
      for (const cell of first) cell.tagName = 'th';
    for (const cell of rows.flat()) joinCell(cell);
  });
}
