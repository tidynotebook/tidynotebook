import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { focusPlace } from '../../lib/focus-place.ts';

/**
 * Keeps the focus on the page after Restore. On a phone the button is in the
 * panel that closes then, so the row of the panel gets the focus. A row from
 * the older versions leaves the list, because the list starts again with the
 * newest ones, and the page gets the focus.
 */
export function useFocusAfterRestore(items: readonly unknown[]): {
  readonly openedRow: RefObject<HTMLButtonElement | null>;
  readonly keepFocus: (closesPanel: boolean) => void;
} {
  const openedRow = useRef<HTMLButtonElement | null>(null);
  const hasRestored = useRef(false);
  useEffect(() => {
    if (!hasRestored.current) return;
    hasRestored.current = false;
    const main = document.querySelector('main');
    if (main !== null && document.activeElement === document.body)
      focusPlace(main);
  }, [items]);
  const keepFocus = useCallback((closesPanel: boolean): void => {
    hasRestored.current = true;
    if (closesPanel) openedRow.current?.focus({ preventScroll: true });
  }, []);
  return { openedRow, keepFocus };
}
