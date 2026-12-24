/** Offsets for rows whose height comes from their content, including each gap. */
export function contentRowOffsets(
  heights: readonly number[],
  gap: number,
): number[] {
  const offsets = [0];
  for (const height of heights)
    offsets.push((offsets.at(-1) ?? 0) + height + gap);
  return offsets;
}

/** The usual height of a row, which a few wrapped names do not change. */
export function usualHeight(heights: readonly number[]): number | null {
  const known = heights.filter((height) => height > 0).sort((a, b) => a - b);
  return known[Math.floor(known.length / 2)] ?? null;
}

/** The window around the view, using measured offsets instead of one stride. */
export function contentRowWindow(
  offsets: readonly number[],
  top: number,
  height: number,
  overscan: number,
): { start: number; end: number; before: number; after: number } {
  const count = Math.max(0, offsets.length - 1);
  const indexAt = (position: number): number => {
    let low = 0;
    let high = count;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if ((offsets[middle + 1] ?? 0) <= position) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  const start = Math.max(0, indexAt(Math.max(0, top)) - overscan);
  const end = Math.min(
    count,
    Math.max(start, indexAt(Math.max(0, top + height)) + 1 + overscan),
  );
  return {
    start,
    end,
    before: offsets[start] ?? 0,
    after: (offsets[count] ?? 0) - (offsets[end] ?? 0),
  };
}

export function scrollTopWithAnchor({
  anchorTop,
  previousTop,
  rowTop,
  rowBottom,
  viewportHeight,
}: {
  readonly anchorTop: number;
  readonly previousTop: number;
  readonly rowTop: number;
  readonly rowBottom: number;
  readonly viewportHeight: number;
}): number | null {
  const next = anchorTop - previousTop;
  return next >= 0 && rowTop >= next && rowBottom <= next + viewportHeight
    ? next
    : null;
}
