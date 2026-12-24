/** Whether two lists hold the same items in the same order. */
export function areSameItems<T>(
  one: readonly T[],
  other: readonly T[],
  isSame: (one: T, other: T) => boolean,
): boolean {
  if (one === other) return true;
  if (one.length !== other.length) return false;
  for (const [index, item] of one.entries()) {
    const next = other[index];
    if (next === undefined || !isSame(item, next)) return false;
  }
  return true;
}
