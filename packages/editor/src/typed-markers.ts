/**
 * Marks that a person types although the editor wrote them already.
 *
 * Enter in a list or a quote writes the marker of the next line, and Enter
 * after a fence opener writes the closing fence. A person who knows Markdown
 * types the same marks by habit. The second list marker made a list inside
 * the item, the second quote mark made a quote inside the quote, and the
 * second fence opened a new code block. The typed mark goes instead.
 *
 * A mark goes only when it repeats the written mark exactly and is the first
 * thing that the person types after it, and only one time. A task marker has
 * two parts, the bullet and the box, and each part goes one time. A typed box
 * with another state wins over the written box. All other text stays. The
 * typed text reaches the note before the mark goes, and the removal is an undo
 * step of its own, so one undo gives back what the person typed.
 */
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { typedCloserSpec } from './fence-close.ts';
import { documentHistory } from './history-controls.ts';
import { parseListLine } from './list-line.ts';

/** The marker that the editor wrote and that a person can still repeat. */
type WrittenMarker = {
  /** The position after the marker. */
  readonly end: number;
  /** Whether the bullet was repeated already, so only the box is left. */
  readonly boxOnly: boolean;
};

const setWrittenMarker = StateEffect.define<WrittenMarker>({
  map: ({ end, boxOnly }, changes) => ({
    end: changes.mapPos(end, -1),
    boxOnly,
  }),
});

/** Writes text that ends with a marker, and puts the caret after it. */
export function writeMarkerSpec(
  from: number,
  to: number,
  insert: string,
): TransactionSpec {
  const end = from + insert.length;
  return {
    changes: { from, to, insert },
    selection: { anchor: end },
    effects: setWrittenMarker.of({ end, boxOnly: false }),
  };
}

/** Whether a transaction only types text at the caret. */
function typesAtCaret(transaction: Transaction): boolean {
  if (!transaction.isUserEvent('input.type')) return false;
  const { main, ranges } = transaction.startState.selection;
  if (ranges.length !== 1 || !main.empty) return false;
  let plain = true;
  let length = 0;
  transaction.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    if (fromA !== main.head || toA !== main.head) plain = false;
    length += inserted.length;
  });
  const after = transaction.newSelection.main;
  return plain && after.empty && after.head === main.head + length;
}

const writtenMarker = StateField.define<WrittenMarker | null>({
  create: () => null,
  update: (marker, transaction) => {
    for (const effect of transaction.effects)
      if (effect.is(setWrittenMarker)) return effect.value;
    if (!transaction.docChanged && transaction.selection === undefined)
      return marker;
    return typesAtCaret(transaction) ? marker : null;
  },
});

/** The two transactions of a space that completes a repeated mark. */
export type RepeatedMarker = {
  /** Writes the space, as the key does. */
  readonly space: TransactionSpec;
  /** Takes the repeated mark out of the text that holds the space. */
  readonly removal: TransactionSpec;
};

/** The change of a space typed at `pos` after a repeated mark, or null. */
export function repeatedMarker(
  state: EditorState,
  pos: number,
): RepeatedMarker | null {
  const marker = state.field(writtenMarker, false) ?? null;
  if (marker === null || pos <= marker.end) return null;
  const { end, boxOnly } = marker;
  const line = state.doc.lineAt(end);
  if (pos !== line.to) return null;
  const typed = state.doc.sliceString(end, pos);
  const written = state.doc.sliceString(line.from, end);
  const quote = /^(?:[ \t]*>)+[ \t]?/.exec(written)?.[0] ?? '';
  const item = parseListLine(written.slice(quote.length));

  const remove = (
    from: number,
    to: number,
    effects: readonly StateEffect<unknown>[] = [],
  ): RepeatedMarker => ({
    // The numbering of lists must not change the text that an undo gives back.
    space: {
      changes: { from: pos, insert: ' ' },
      selection: { anchor: pos + 1 },
      userEvent: 'input.type',
      filter: false,
    },
    removal: {
      changes: { from, to },
      selection: { anchor: pos + 1 - (to - from) },
      effects,
      annotations: isolateHistory.of('full'),
      userEvent: 'input.type',
      scrollIntoView: true,
    },
  });

  if (item === null) {
    const marks = (text: string): string => text.replace(/[ \t]/g, '');
    return quote !== '' && marks(typed) === marks(quote)
      ? remove(end, pos + 1)
      : null;
  }
  if (item.task !== '' && /^\[[ xX]\]$/.test(typed))
    return remove(end - item.task.length, end);
  if (boxOnly || typed !== item.bullet) return null;
  return remove(
    end,
    pos + 1,
    item.task === '' ? [] : [setWrittenMarker.of({ end, boxOnly: true })],
  );
}

/** Writes the typed mark, and then removes it in an undo step of its own. */
function takeRepeatedMarker(view: EditorView, repeated: RepeatedMarker): void {
  const history = view.state.facet(documentHistory);
  view.dispatch(repeated.space);
  history?.closeStep();
  view.dispatch(repeated.removal);
  history?.closeStep();
}

/** Takes the marks that a person types a second time. */
export function typedMarkers(): Extension {
  return [
    writtenMarker,
    EditorView.inputHandler.of((view, from, to, text) => {
      if (from !== to || view.composing || view.state.readOnly) return false;
      if (text === ' ') {
        const repeated = repeatedMarker(view.state, from);
        if (repeated === null) return false;
        takeRepeatedMarker(view, repeated);
        return true;
      }
      const closer = /^[`~$]$/.test(text)
        ? typedCloserSpec(view.state, from, text)
        : null;
      if (closer === null) return false;
      view.dispatch(closer);
      return true;
    }),
  ];
}
