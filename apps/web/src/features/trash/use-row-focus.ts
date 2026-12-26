import { useCallback, useEffect, useRef } from 'react';
import { focusPlace } from '../../lib/focus-place.ts';

/**
 * Keeps the focus in Trash when a row goes away after a press in it.
 * `rows` is the number of rows. The answer takes the place of the row before
 * the change, and the row that then has this place gets the focus: on its last
 * button, or on `button`, the place of the pressed one.
 */
export function useRowFocus(
  rows: number,
): (at: number, button?: number) => void {
  const gone = useRef<{
    readonly at: number;
    readonly button: number;
    readonly rows: number;
  } | null>(null);
  useEffect(() => {
    if (gone.current === null || rows >= gone.current.rows) return;
    const { at, button: place } = gone.current;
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
          : Array.from(row.querySelectorAll('button')).at(place);
      if (button === undefined) focusPlace(main);
      else button.focus();
    });
  }, [rows]);
  return useCallback(
    (at, button = -1) => {
      gone.current = { at, button, rows };
    },
    [rows],
  );
}
