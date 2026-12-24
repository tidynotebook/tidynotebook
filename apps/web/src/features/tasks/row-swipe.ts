/** The distances of a swipe on a row, in CSS pixels. */
const startDistance = 8;
const openDistance = 72;
/** After the open distance the row follows the finger more slowly. */
const resistance = 4;

/**
 * Whether a press became a swipe to the left. Answers `null` while the finger
 * did not move far enough to tell, and false for a scroll.
 */
export function swipeStarts(x: number, y: number): boolean | null {
  if (Math.max(Math.abs(x), Math.abs(y)) < startDistance) return null;
  return x < 0 && Math.abs(x) > Math.abs(y);
}

/** How far the row stands to the left. */
export function swipeOffset(x: number): number {
  const distance = Math.max(0, -x);
  return distance <= openDistance
    ? distance
    : openDistance + (distance - openDistance) / resistance;
}

/** Whether the end of the swipe opens the picker. */
export function swipeOpens(offset: number): boolean {
  return offset >= openDistance;
}
