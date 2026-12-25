import {
  StateEffect,
  StateField,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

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

/** Marks one place of the note and brings it to the middle of the view. */
export function showFoundPlace(view: EditorView, range: PlaceRange): void {
  const change = markOfPlace(view.state, range);
  if (change !== null) view.dispatch(change);
}
