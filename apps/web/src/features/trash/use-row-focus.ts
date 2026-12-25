import { useCallback, useEffect, useRef } from 'react';
import { focusPlace } from '../../lib/focus-place.ts';

/**
 * Keeps the focus in Trash when the row that opened the dialog goes away.
 * `rows` is the number of rows. The answer takes the place of the row before
 * the deletion, and the row that then has this place gets the focus.
 */
export function useRowFocus(rows: number): (at: number) => void {
  const gone = useRef<{ readonly at: number; readonly rows: number } | null>(
    null,
  );
  useEffect(() => {
    if (gone.current === null || rows >= gone.current.rows) return;
    const { at } = gone.current;
    gone.current = null;
    // The dialog gives the focus back first, also to a row that is gone.
    window.requestAnimationFrame(() => {
      const main = document.querySelector('main');
      if (main === null || document.activeElement !== document.body) return;
      const row = Array.from(main.querySelectorAll('li')).at(
        Math.min(at, rows - 1),
      );
      const button =
        rows === 0 || row === undefined
          ? undefined
          : Array.from(row.querySelectorAll('button')).at(-1);
      if (button === undefined) focusPlace(main);
      else button.focus();
    });
  }, [rows]);
  return useCallback(
    (at) => {
      gone.current = { at, rows };
    },
    [rows],
  );
}
