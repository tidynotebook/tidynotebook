import { useEffect, useRef, type RefObject } from 'react';

/**
 * Calls `finish` after a press outside the editor of a row, or outside the add
 * line while it has no words.
 * Answers the handler of a press inside it.
 */
export function usePressOutside(
  isRow: boolean,
  words: string,
  finish: RefObject<() => void>,
): () => void {
  const pressInsideEditor = useRef(false);
  const listens = isRow || !words;
  useEffect(() => {
    if (!listens) return;
    function startPress() {
      pressInsideEditor.current = false;
    }
    function outside(event: MouseEvent) {
      // The second click of a double press on "Add task", which is gone.
      if (!isRow && event.detail > 1) {
        if (!pressInsideEditor.current)
          document.getElementById('task-title')?.focus();
        return;
      }
      if (
        event.detail !== 0 &&
        !pressInsideEditor.current &&
        !(
          event.target instanceof Element &&
          event.target.closest(
            isRow
              ? // The side panel shows more fields of the same task, so work
                // there, in its pickers or on its sheet scrim keeps the editor.
                '#task-add-notice, #frame-side, [data-frame-side-scrim], [role="dialog"]'
              : '[aria-controls="task-line"], #task-add-notice',
          )
        )
      )
        finish.current();
    }
    // By click capture the target is fixed, and the form can close before a row navigates.
    document.addEventListener('pointerdown', startPress, true);
    document.addEventListener('click', outside, true);
    return () => {
      document.removeEventListener('pointerdown', startPress, true);
      document.removeEventListener('click', outside, true);
    };
  }, [isRow, listens, finish]);
  return () => {
    pressInsideEditor.current = true;
  };
}
