/**
 * Marks that a person types although the editor wrote them already.
 *
 * Enter in a list or a quote writes the marker of the next line, and Enter
 * after a fence opener writes the closing fence. A person who knows Markdown
 * types the same marks by habit. The second list marker made a list inside
 * the item, the second quote mark made a quote inside the quote, and the
 * second fence opened a new code block. The typed mark goes instead.
 *
 * Only the line of the marker that Enter wrote takes part, and only until the
 * caret leaves it, so a person can still write any nesting on another line.
 */
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { typedCloserSpec } from './fence-close.ts';
import { parseListLine } from './list-line.ts';

/** States that Enter wrote the marker which ends at this position. */
export const writtenMarker = StateEffect.define<number>({
  map: (end, changes) => changes.mapPos(end, -1),
});

/** The end of the marker that Enter wrote on the line of the caret. */
const markerEnd = StateField.define<number | null>({
  create: () => null,
  update: (end, transaction) => {
    for (const effect of transaction.effects)
      if (effect.is(writtenMarker)) return effect.value;
    if (end === null) return null;
    const mapped = transaction.changes.mapPos(end, -1);
    const { main } = transaction.newSelection;
    const line = transaction.newDoc.lineAt(mapped);
    return main.head >= mapped && main.head <= line.to ? mapped : null;
  },
});

/** Whether `typed` is the mark that ends `written`, the start of a line. */
function repeats(written: string, typed: string): boolean {
  const quote = /^(?:[ \t]*>)+[ \t]?/.exec(written)?.[0] ?? '';
  const item = parseListLine(written.slice(quote.length));
  if (item === null) return quote !== '' && typed === '>';
  if (item.task !== '' && /^\[[ xX]?\]$/.test(typed)) return true;
  return item.kind === 'ordered'
    ? /^\d{1,9}[.)]$/.test(typed)
    : /^[-*+]$/.test(typed);
}

/** The change of a space typed at `pos` after a repeated mark, or null. */
export function repeatedMarkerSpec(
  state: EditorState,
  pos: number,
): TransactionSpec | null {
  const end = state.field(markerEnd, false) ?? null;
  if (end === null || pos <= end) return null;
  const line = state.doc.lineAt(end);
  if (pos !== line.to) return null;
  const typed = state.doc.sliceString(end, pos);
  const written = state.doc.sliceString(line.from, end);
  if (!repeats(written, typed)) return null;
  return {
    changes: { from: end, to: pos },
    selection: { anchor: end },
    userEvent: 'input.type',
    scrollIntoView: true,
  };
}

/** Takes the marks that a person types a second time. */
export function typedMarkers(): Extension {
  return [
    markerEnd,
    EditorView.inputHandler.of((view, from, to, text) => {
      if (from !== to || view.composing || view.state.readOnly) return false;
      const spec =
        text === ' '
          ? repeatedMarkerSpec(view.state, from)
          : /^[`~$]$/.test(text)
            ? typedCloserSpec(view.state, from, text)
            : null;
      if (spec === null) return false;
      view.dispatch(spec);
      return true;
    }),
  ];
}
