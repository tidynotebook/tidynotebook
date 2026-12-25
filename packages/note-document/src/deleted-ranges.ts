/** The deleted ranges of one writer, as sets of clocks. */
export type Range = { readonly clock: number; readonly len: number };

const inOrder = (ranges: readonly Range[]): Range[] =>
  [...ranges].sort((one, other) => one.clock - other.clock);

/** Whether no range is empty and no two of them hold the same clock. */
export function rangesAreSeparate(ranges: readonly Range[]): boolean {
  let end = 0;
  for (const { clock, len } of inOrder(ranges)) {
    if (len <= 0 || clock < end) return false;
    end = clock + len;
  }
  return true;
}

/** Whether every range of `inner` lies inside the union of `outer`. */
export function rangesCovered(
  inner: readonly Range[],
  outer: readonly Range[],
): boolean {
  const held = inOrder(outer);
  let at = 0;
  // The union of `held` up to `at` has no gap between these two clocks.
  let start = 0;
  let end = 0;
  for (const { clock, len } of inOrder(inner)) {
    if (len <= 0) continue;
    for (
      let next = held[at];
      next !== undefined && next.clock <= Math.max(clock, end);
      next = held[(at += 1)]
    ) {
      if (next.clock > end) start = next.clock;
      end = Math.max(end, next.clock + next.len);
    }
    if (clock < start || clock + len > end) return false;
  }
  return true;
}
