/** Column alignment taken from the delimiter row of a table. */
export type ColumnAlign = 'left' | 'center' | 'right' | null;

/** Reads the per-column alignment of one GFM delimiter row. */
export function tableAlignments(row: string): readonly ColumnAlign[] {
  const trimmed = row.trim();
  const inner =
    trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 1
      ? trimmed.slice(1, -1)
      : trimmed;
  return inner.split('|').map((cell): ColumnAlign => {
    const text = cell.trim();
    const left = text.startsWith(':');
    const right = text.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

/** One piece of the delimiter row of a table. */
export type DelimiterPart = {
  readonly from: number;
  readonly to: number;
  /** True for a `|` separator, false for the dashes of one column. */
  readonly pipe: boolean;
};

/**
 * The separators and the column runs of one GFM delimiter row.
 *
 * The parser reports the whole delimiter row as one node, so the pieces come
 * from the text of that node. This is the same source that
 * {@link tableAlignments} already reads, and it is the text of one tree node
 * rather than a scan of the document.
 *
 * The pieces cover the row without a gap, so every row of the table carries
 * the same number of boxes and the columns of the table line up.
 */
export function delimiterRowParts(
  text: string,
  offset: number,
): readonly DelimiterPart[] {
  const parts: DelimiterPart[] = [];
  let start = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] !== '|') continue;
    if (at > start)
      parts.push({ from: offset + start, to: offset + at, pipe: false });
    parts.push({ from: offset + at, to: offset + at + 1, pipe: true });
    start = at + 1;
  }
  if (text.length > start)
    parts.push({ from: offset + start, to: offset + text.length, pipe: false });
  return parts;
}
