import { useEffect, useRef } from 'react';
import { focusPlace } from '../../lib/focus-place.ts';

const rowsOf = (page: Element | null) =>
  Array.from(page?.querySelectorAll<HTMLElement>('li') ?? []);

/**
 * Keeps the focus in Needs attention when the action of a row removes the row.
 * The row that then has its place gets the focus, else the heading does.
 * The answer remembers the row that has the focus now.
 */
export function useNextRowFocus(): () => void {
  const left = useRef<{
    readonly row: HTMLElement;
    readonly at: number;
  } | null>(null);
  useEffect(() => {
    if (!left.current || left.current.row.isConnected) return;
    const { at } = left.current;
    left.current = null;
    if (document.activeElement !== document.body) return;
    const page = document.querySelector('main');
    const next = rowsOf(page).at(at) ?? rowsOf(page).at(-1);
    const button = next?.querySelector('button');
    const heading = page?.querySelector('h1');
    if (button) button.focus();
    else if (heading) focusPlace(heading);
  });
  return () => {
    const row = document.activeElement?.closest<HTMLElement>('main li');
    left.current = row
      ? { row, at: rowsOf(document.querySelector('main')).indexOf(row) }
      : null;
  };
}
