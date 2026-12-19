import type { KeyboardEvent, RefObject } from 'react';
import { isComposingKey } from './composition.ts';
import { menuButtons } from './menu-buttons.ts';

/**
 * The keys of the field.
 *
 * Down Arrow moves to the first row, Enter runs it, and Escape clears a
 * query before it closes the menu. Every other key, Home and End too, stays
 * with the text. While an input method composes a word, every key belongs to
 * the composition, so Enter that confirms a candidate does not run a row.
 */
export function onMenuSearchKey(
  event: KeyboardEvent<HTMLInputElement>,
  {
    rows,
    runFirst,
    query,
    onQuery,
  }: {
    readonly rows: RefObject<HTMLElement | null>;
    readonly runFirst: () => void;
    readonly query: string;
    readonly onQuery: (query: string) => void;
  },
): void {
  if (isComposingKey(event.nativeEvent)) return;
  if (event.key === 'Escape' && query !== '') {
    event.preventDefault();
    event.stopPropagation();
    onQuery('');
  } else if (event.key === 'ArrowDown') {
    const first = menuButtons(rows.current)[0];
    if (first === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    first.focus();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    runFirst();
  }
}
