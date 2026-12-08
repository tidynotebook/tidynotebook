import { useEffect, useRef } from 'react';

const keepsDetails =
  '[data-task-row], button, a, input, textarea, select, label, summary, form, [role="menu"], [role="dialog"], [role="separator"], [contenteditable]';

/**
 * A press on the empty part of the task page closes the docked details. A
 * press on a row, a control, a form or a popup keeps them, and so does a
 * press outside the page, such as the navigation or the details themselves.
 */
export function closesDetails(target: {
  closest(selector: string): unknown;
}): boolean {
  return !!target.closest('main') && !target.closest(keepsDetails);
}

/** A menu or a picker that is open over the page. */
const openPopup = '[aria-haspopup][aria-expanded="true"], [role="menu"]';

/** Closes the docked details on a click on the empty part of the page. */
export function useEmptyClickClose(docked: boolean, close: () => void) {
  const closeOnEmptyClick = useRef(close);
  closeOnEmptyClick.current = close;
  useEffect(() => {
    if (!docked) return;
    let press: { x: number; y: number } | null = null;
    function down(event: PointerEvent) {
      // The first press outside an open popup only closes the popup. A press
      // on a row or a control keeps the details, wherever it ends.
      press =
        event.button === 0 &&
        event.isPrimary &&
        event.target instanceof Element &&
        closesDetails(event.target) &&
        !document.querySelector(openPopup)
          ? { x: event.clientX, y: event.clientY }
          : null;
    }
    // A drag keeps the details, also when it ends where it started.
    function move(event: PointerEvent) {
      if (
        press &&
        event.isPrimary &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4
      )
        press = null;
    }
    function click(event: MouseEvent) {
      const start = press;
      press = null;
      if (
        !start ||
        event.detail === 0 ||
        !(event.target instanceof Element) ||
        !window.getSelection()?.isCollapsed
      )
        return;
      if (closesDetails(event.target)) closeOnEmptyClick.current();
    }
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointermove', move, true);
    document.addEventListener('click', click);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('click', click);
    };
  }, [docked]);
}
