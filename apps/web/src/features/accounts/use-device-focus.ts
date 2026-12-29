import { useEffect, useRef } from 'react';
import { focusPlace } from '../../lib/focus-place.ts';

/**
 * Keeps the focus in a list when the row of the pressed button goes away. The
 * row that then has its place gets the focus, or the heading of the page after
 * the last row. `count` is the number of rows, with one button first in each.
 */
export function useDeviceFocus(count: number) {
  const list = useRef<HTMLUListElement>(null);
  const gone = useRef<{ readonly at: number; readonly count: number }>(null);
  useEffect(() => {
    const row = gone.current;
    if (row === null || list.current === null || count >= row.count) return;
    gone.current = null;
    if (document.activeElement !== document.body) return;
    const button =
      list.current.querySelectorAll<HTMLElement>('li button')[
        Math.min(row.at, count - 1)
      ];
    const page = list.current.closest<HTMLElement>('[role=dialog], main');
    if (count > 0 && button !== undefined) button.focus();
    else if (page !== null) focusPlace(page);
  }, [count]);
  return {
    list,
    leaveRow: (at: number): void => {
      gone.current = { at, count };
    },
  };
}
