/**
 * The change that sets and removes an inline mark, such as bold or a highlight.
 */
import {
  EditorSelection,
  type EditorState,
  type SelectionRange,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import { joinsHighlight } from '@tidynotebook/markdown';

/** The inline markers this module can toggle. */
export type InlineMarker = '**' | '*' | '`' | '~~' | '==';

/** The range with each word that it touches, because no highlight splits one. */
function wholeWords(doc: Text, { from, to }: SelectionRange): SelectionRange {
  while (from > 0 && joinsHighlight(doc.sliceString(from - 1, from))) from -= 1;
  while (to < doc.length && joinsHighlight(doc.sliceString(to, to + 1)))
    to += 1;
  return EditorSelection.range(from, to);
}

/** The state with whole words selected, and each word in one range. */
function withWholeWords(state: EditorState): EditorState {
  const joined: SelectionRange[] = [];
  let main = 0;
  state.selection.ranges.forEach((selected, index) => {
    const range = wholeWords(state.doc, selected);
    const last = joined.at(-1);
    if (last !== undefined && range.from <= last.to)
      joined[joined.length - 1] = EditorSelection.range(
        last.from,
        Math.max(last.to, range.to),
      );
    else joined.push(range);
    if (index === state.selection.mainIndex) main = joined.length - 1;
  });
  return state.update({
    selection: EditorSelection.create(joined, main),
    filter: false,
  }).state;
}

/**
 * Toggles one inline marker around every selection range.
 *
 * Markers directly outside the range and markers at both ends inside the
 * range are both recognised, so bold applied to bold text removes it whether
 * the selection includes the stars or not. A one character marker never
 * unwraps a doubled marker, so italic on `**bold**` adds emphasis instead of
 * breaking the bold pair.
 */
export function toggleInlineSpec(
  state: EditorState,
  marker: InlineMarker,
): TransactionSpec {
  const width = marker.length;
  const doubled = `${marker}${marker}`;
  // No highlight splits a word, so two carets in one word are one highlight.
  const ranges = marker === '==' ? withWholeWords(state) : state;
  return ranges.changeByRange((range) => {
    const { from, to } = range;
    const before = state.doc.sliceString(Math.max(0, from - width), from);
    const after = state.doc.sliceString(
      to,
      Math.min(state.doc.length, to + width),
    );
    const wider =
      state.doc.sliceString(Math.max(0, from - width * 2), from) === doubled &&
      state.doc.sliceString(to, Math.min(state.doc.length, to + width * 2)) ===
        doubled;
    if (before === marker && after === marker && !(width === 1 && wider))
      return {
        changes: [
          { from: from - width, to: from },
          { from: to, to: to + width },
        ],
        range: EditorSelection.range(from - width, to - width),
      };
    const inner = state.doc.sliceString(from, to);
    if (
      inner.length >= width * 2 &&
      inner.startsWith(marker) &&
      inner.endsWith(marker)
    )
      return {
        changes: [
          { from, to: from + width },
          { from: to - width, to },
        ],
        range: EditorSelection.range(from, to - width * 2),
      };
    return {
      changes: [
        { from, insert: marker },
        { from: to, insert: marker },
      ],
      range: range.empty
        ? EditorSelection.cursor(from + width)
        : EditorSelection.range(from + width, to + width),
    };
  });
}
