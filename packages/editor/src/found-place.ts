import { ensureSyntaxTree } from '@codemirror/language';
import {
  RangeSet,
  StateEffect,
  StateField,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { buildPreview } from './live-preview.ts';
import { showSourceAtCaret } from './reveal.ts';

type PlaceRange = { readonly from: number; readonly to: number };

const markPlace = StateEffect.define<PlaceRange>();

const placeMark = Decoration.mark({
  class: 'cm-searchMatch cm-searchMatch-selected',
});

/** The place that a search opened, until a person edits or moves the caret. */
export const foundPlace = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    for (const effect of transaction.effects)
      if (effect.is(markPlace))
        return Decoration.set(
          placeMark.range(effect.value.from, effect.value.to),
        );
    return transaction.docChanged || transaction.selection !== undefined
      ? Decoration.none
      : marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The change that marks one place, or `null` when the note lacks it. */
export function markOfPlace(
  state: EditorState,
  range: PlaceRange,
): TransactionSpec | null {
  const to = Math.min(range.to, state.doc.length);
  const from = Math.min(range.from, to);
  if (from === to) return null;
  return {
    selection: { anchor: from },
    effects: [
      ...(state.field(foundPlace, false) === undefined
        ? [StateEffect.appendConfig.of(foundPlace)]
        : []),
      markPlace.of({ from, to }),
      EditorView.scrollIntoView(from, { y: 'center' }),
    ],
  };
}

/** How long the parser may read on to a place that a search found. */
const parseMs = 200;

/** Whether a note that a person only reads shows nothing of a place. */
export function isHiddenPlace(state: EditorState, place: PlaceRange): boolean {
  const to = Math.min(place.to, state.doc.length);
  const from = Math.min(place.from, to);
  const tree = ensureSyntaxTree(state, to, parseMs);
  if (tree === null) return true;
  const lines = {
    from: state.doc.lineAt(from).from,
    to: state.doc.lineAt(to).to,
  };
  const { decorations } = buildPreview(
    state,
    [lines],
    { from: -1, to: -1 },
    tree,
  );
  // The pictures and the formulas of the note stand in the state.
  const drawn = state
    .facet(EditorView.decorations)
    .filter((set) => typeof set !== 'function');
  let isHidden = true;
  RangeSet.spans([decorations, ...drawn], from, to, {
    span: (start, end) => {
      if (end > start) isHidden = false;
    },
    point: () => {},
  });
  return isHidden;
}

/**
 * Marks one place of the note and brings it to the middle of the view. A place
 * in hidden text, such as the address of a link, shows its source.
 */
export function showFoundPlace(view: EditorView, range: PlaceRange): void {
  const change = markOfPlace(view.state, range);
  if (change === null) return;
  view.dispatch(change);
  if (isHiddenPlace(view.state, range))
    view.dispatch({ effects: showSourceAtCaret });
}
