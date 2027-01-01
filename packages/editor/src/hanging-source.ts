/**
 * Clicks on a source that hangs in the margin, and text composed in it.
 *
 * The source stands outside the box of its line. The editor finds a place in a
 * line by the order of its parts from left to right, and in a numbered item it
 * takes the number for the closest part. The browser knows the character.
 */
import { EditorSelection, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

function clickedPlace(view: EditorView, event: MouseEvent): number | null {
  const { target, clientX, clientY } = event;
  if (!(target instanceof Element) || !target.closest('.cm-np-hang-source'))
    return null;
  // Safari before 26.2 has only the older function.
  const page = view.dom.ownerDocument;
  if (Reflect.has(page, 'caretPositionFromPoint')) {
    const place = page.caretPositionFromPoint(clientX, clientY);
    return place && view.posAtDOM(place.offsetNode, place.offset);
  }
  const range = page.caretRangeFromPoint(clientX, clientY);
  return range && view.posAtDOM(range.startContainer, range.startOffset);
}

const composesSource = 'data-composes-source';

/** Shows a source in the line while a person composes text in it. */
const composedSource = [
  EditorView.domEventHandlers({
    compositionstart(_event, view) {
      const { node } = view.domAtPos(view.state.selection.main.head);
      const parent = node instanceof Element ? node : node.parentElement;
      view.dom.toggleAttribute(
        composesSource,
        parent?.closest('.cm-np-hang-source') != null,
      );
    },
    compositionend(_event, view) {
      view.dom.removeAttribute(composesSource);
    },
    blur(_event, view) {
      view.dom.removeAttribute(composesSource);
    },
  }),
  // A composition can also end without the event of the browser.
  EditorView.updateListener.of(({ view }) => {
    if (!view.compositionStarted) view.dom.removeAttribute(composesSource);
  }),
];

const sourceClicks = EditorView.mouseSelectionStyle.of((view, event) => {
  if (event.button !== 0 || event.detail !== 1) return null;
  let start = clickedPlace(view, event);
  if (start === null) return null;
  return {
    get(current, extend) {
      const head =
        clickedPlace(view, current) ??
        view.posAtCoords({ x: current.clientX, y: current.clientY }, false);
      const { main } = view.state.selection;
      return EditorSelection.single(
        extend ? main.anchor : (start ?? head),
        head,
      );
    },
    update({ changes }) {
      if (start !== null) start = changes.mapPos(start);
    },
  };
});

export const hangingSourceInput: Extension = [sourceClicks, composedSource];
