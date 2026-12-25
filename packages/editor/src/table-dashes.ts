/** The dashes of the delimiter row of a table. */
import type { ColumnAlign } from './live-preview/delimiter-row.ts';

/** The dashes of one delimiter cell, with the colons of its alignment. */
function delimiterCell(align: ColumnAlign, width: number): string {
  const left = align === 'left' || align === 'center' ? ':' : '';
  const right = align === 'right' || align === 'center' ? ':' : '';
  const dashes = Math.max(1, width - left.length - right.length);
  return `${left}${'-'.repeat(dashes)}${right}`;
}

/**
 * The delimiter row over columns of these widths, and the text of its cells.
 *
 * A row with no spaces beside its pipes keeps that form: a new space goes to the
 * place of a new colon, and the edits of two people then make `: ---`, which is
 * no table. New dashes beside a single dash also meet a new colon, so a row with
 * such a cell gets none.
 */
export function delimiterRow(
  alignments: readonly ColumnAlign[],
  widths: readonly number[],
  before: string,
): {
  readonly text: string;
  readonly cells: readonly string[];
  readonly padding: string;
} {
  const spaced = !/[-:]\||\|[-:]/.test(before);
  const single = /(?<![-:])-(?!-)/.test(before);
  const padding = spaced ? ' ' : '';
  const cells = widths.map((width, column) =>
    delimiterCell(
      alignments[column] ?? null,
      single ? 1 : width + (spaced ? 0 : 2),
    ),
  );
  const padded = cells.map((cell) => `${padding}${cell}${padding}`);
  return { text: `|${padded.join('|')}|`, cells, padding };
}

/**
 * Where the last dash of a delimiter cell stands. New dashes go before it and a
 * new colon goes after it, so the colon of one person stays at the end when
 * another person makes the column wider.
 */
export function lastDash(
  text: string,
  { from, to }: { readonly from: number; readonly to: number },
): number {
  return to > from ? text.lastIndexOf('-', to - 1) : from;
}
