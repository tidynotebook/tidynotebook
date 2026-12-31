/**
 * Clicks on a source that hangs in the margin, text composed in it, and the key
 * that deletes to the start of the row.
 *
 * The source stands outside the box of its line. The editor finds a place in a
 * line by the order of its parts from left to right, and in a numbered item it
 * takes the number for the closest part. The browser knows the character.
 */
import {
  EditorSelection,
  Prec,
  type Extension,
  type SelectionRange,
} from '@codemirror/state';
import { EditorView, keymap, type Command } from '@codemirror/view';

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

/** The quote marks and the heading mark that can hang at the start of a line. */
const hangingMarks = /^[ \t]*(?=[>#])(?:>[ \t]*)*(?:#{1,6}(?=[ \t]|$)[ \t]*)?/;

/**
 * Deletes to the start of the row, with the marks that hang before its text.
 *
 * The editor finds the start of the row at the first letter that it draws, and
 * the marks in the margin and the hidden marks of a bold word or a link stand
 * before it. A later row of the line goes to the next binding.
 */
export const deleteWithMarks: Command = (view) => {
  const { state } = view;
  if (state.readOnly) return false;
  let hasMarks = false;
  const changes = state.changeByRange((range) => {
    const { head, empty } = range;
    const line = state.doc.lineAt(head);
    let { from } = range;
    if (empty) {
      const rowStart = (at: SelectionRange): number =>
        view.moveToLineBoundary(at, false).head;
      from = rowStart(range);
      const marks = hangingMarks.exec(line.text)?.[0].length ?? 0;
      const text = EditorSelection.cursor(line.from + marks, 1);
      if (marks > 0 && from > line.from && from === rowStart(text)) {
        from = line.from;
        hasMarks = true;
      }
      if (from >= head) from = Math.max(0, head - 1);
    }
    return {
      changes: { from, to: range.to },
      range: EditorSelection.cursor(from, -1),
    };
  });
  if (!hasMarks) return false;
  view.dispatch(
    state.update(changes, {
      scrollIntoView: true,
      userEvent: 'delete.backward',
    }),
  );
  return true;
};

export const hangingSourceInput: Extension = [
  sourceClicks,
  composedSource,
  Prec.high(keymap.of([{ mac: 'Cmd-Backspace', run: deleteWithMarks }])),
];
