/** The dashes of the delimiter row of a table. */
import type { ColumnAlign } from './live-preview/delimiter-row.ts';

/** The dashes of one delimiter cell, with the colons of its alignment. */
export function delimiterCell(align: ColumnAlign, width: number): string {
  if (align === 'left') return `:${'-'.repeat(width - 1)}`;
  if (align === 'right') return `${'-'.repeat(width - 1)}:`;
  if (align === 'center') return `:${'-'.repeat(width - 2)}:`;
  return '-'.repeat(width);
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
