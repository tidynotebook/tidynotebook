import { useRef } from 'react';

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

/**
 * The first of the lists that are the same, so work that depends on the list
 * does not run again. Each save gives a new list of all notes, and most saves
 * change only the time of one note.
 */
export function useSameItems<T>(
  items: readonly T[],
  isSame: (one: T, other: T) => boolean,
): readonly T[] {
  const kept = useRef(items);
  if (!areSameItems(kept.current, items, isSame)) kept.current = items;
  return kept.current;
}
