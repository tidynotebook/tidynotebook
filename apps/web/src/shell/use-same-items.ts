import { useRef } from 'react';
import { areSameItems } from '../lib/same-items.ts';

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
