import { Decoration, type Direction } from '@codemirror/view';

/**
 * The classes of the marks that lay a line out in cells.
 *
 * The marker line of a list item is a row of a lead cell and a body cell, and
 * a row of a table is a row of cells. Each cell is one mark element with a
 * `display` of a table cell in `editor-theme.ts`, so the line reads right
 * only while each cell is one element. CodeMirror splits a mark element
 * around a mark that wraps part of it, and every split part became a cell of
 * its own: a find match inside the text of a task put the matched word in a
 * narrow cell at the right edge, one letter on each line.
 *
 * These marks are the layout of the line and not a look of its text, so they
 * leave the build in `PreviewBuild.layout`, which the view draws as
 * outer decorations. An outer mark wraps every other mark of every source,
 * so no other mark can split a cell. `editor-theme.test.ts` holds every cell
 * rule of the theme to this list.
 */
export const layoutClasses: ReadonlySet<string> = new Set([
  'cm-np-list-lead',
  'cm-np-list-body',
  'cm-np-table-lead',
  'cm-np-table-gap',
  'cm-np-table-cell',
  'cm-np-table-head',
]);

/**
 * The mark of one cell of a line.
 *
 * The first class names the cell and must be one of {@link layoutClasses},
 * so a cell cannot leave the build in the wrong set.
 *
 * A cell is inclusive at both edges. CodeMirror draws a widget or a hidden
 * range that starts where a mark starts before the mark opens, unless the
 * mark is inclusive at its start, and one that ends where a mark ends after
 * the mark closes, unless the mark is inclusive at its end. Either one was
 * then a loose node in the row, which the browser wrapped in an anonymous
 * cell of its own: a drawn number before the lead broke over two lines, the
 * hidden padding of a table cell took the width of a column, and the hidden
 * marks of the bold word that ends an item stood beside the body.
 */
export function cellMark(
  classes: readonly string[],
  attributes?: Record<string, string>,
  direction?: Direction,
): Decoration {
  const [cell] = classes;
  if (cell === undefined || !layoutClasses.has(cell))
    throw new Error(`Not a cell class: ${String(cell)}`);
  return Decoration.mark({
    class: classes.filter((part) => part !== '').join(' '),
    ...(attributes === undefined ? {} : { attributes }),
    ...(direction === undefined ? {} : { bidiIsolate: direction }),
    inclusive: true,
  });
}

/** Whether a cell states the direction of its own text. */
export function isDirected(cell: Decoration): boolean {
  const direction: unknown = cell.spec.bidiIsolate;
  return direction !== undefined;
}
