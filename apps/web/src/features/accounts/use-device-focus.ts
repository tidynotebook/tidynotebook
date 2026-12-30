import { useEffect, useRef } from 'react';
import { focusPlace } from '../../lib/focus-place.ts';

/**
 * Keeps the focus in a list when the row of the pressed button goes away. The
 * row that then has its place gets the focus, or the heading of the page after
 * the last row. `ids` names the rows, with one button first in each.
 */
export function useDeviceFocus(ids: readonly string[]) {
  const list = useRef<HTMLUListElement>(null);
  const gone = useRef<{ readonly id: string; at: number }>(null);
  useEffect(() => {
    const row = gone.current;
    if (row === null || list.current === null) return;
    // The list can lose a different row first.
    const at = ids.indexOf(row.id);
    if (at >= 0) {
      row.at = at;
      return;
    }
    gone.current = null;
    if (document.activeElement !== document.body) return;
    const button =
      list.current.querySelectorAll<HTMLElement>('li button')[
        Math.min(row.at, ids.length - 1)
      ];
    const page = list.current.closest<HTMLElement>('[role=dialog], main');
    if (ids.length > 0 && button !== undefined) button.focus();
    else if (page !== null) focusPlace(page);
  }, [ids]);
  return {
    list,
    leaveRow: (id: string): void => {
      gone.current = { id, at: ids.indexOf(id) };
    },
  };
}
