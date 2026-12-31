/**
 * Clicks on a source that hangs in the margin.
 *
 * The source stands outside the box of its line. The editor finds a place in a
 * line by the order of its parts from left to right, and in a numbered item it
 * takes the number for the closest part. The browser knows the character.
 */
import { EditorSelection } from '@codemirror/state';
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

export const hangingSourceClicks = EditorView.mouseSelectionStyle.of(
  (view, event) => {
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
  },
);
