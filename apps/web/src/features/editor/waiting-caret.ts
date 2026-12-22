/**
 * A press on the text of a note that takes no input yet (record 0265).
 *
 * The note checks its copy for a moment after it opens, and the browser gives
 * no focus to text that nobody can change. The press puts the caret at its
 * place in the state of the editor, so the caret follows the work that the
 * check brings. The focus follows when the input opens, unless the person
 * moved it to another control in the meantime.
 */
import type { EditorView } from '@tidynotebook/editor';

/** What the wait uses of the editor and the page. */
type WaitingView = Pick<EditorView, 'posAtCoords' | 'dispatch' | 'focus'> & {
  readonly contentDOM: Pick<
    HTMLElement,
    'addEventListener' | 'removeEventListener'
  >;
};

/**
 * Hears the presses until the answer runs. `opened` states that the input
 * opened, `focusIsFree` that no control holds the focus, and `isControl` that a
 * press belongs to a control in the text, which keeps the caret in its place.
 */
export function waitForInput(
  view: WaitingView,
  focusIsFree: () => boolean,
  isControl: (pressed: EventTarget | null) => boolean,
): (opened: boolean) => void {
  let pressed = false;
  const press = (event: PointerEvent): void => {
    if (event.defaultPrevented || isControl(event.target)) return;
    pressed = true;
    // The editor places the caret of a mouse itself, and leaves a touch to
    // the browser, which places no caret here.
    if (event.pointerType === 'mouse') return;
    const at = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
    view.dispatch({ selection: { anchor: at }, userEvent: 'select.pointer' });
  };
  view.contentDOM.addEventListener('click', press);
  return (opened) => {
    view.contentDOM.removeEventListener('click', press);
    if (opened && pressed && focusIsFree()) view.focus();
  };
}
