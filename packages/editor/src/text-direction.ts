/**
 * The direction of each line of a note.
 *
 * A line whose first letter is from a script such as Arabic or Hebrew runs from
 * right to left. The first letter comes from the text of the note, so a line
 * does not turn when the caret shows its Markdown marks. Code, math and front
 * matter keep their direction, and a table states it for each cell
 * (`./live-preview/tables.ts`).
 *
 * A line that runs from left to right gets no attribute, so a note with no such
 * script has the same elements as before.
 */
import { syntaxTree } from '@codemirror/language';
import type { EditorState, Extension, Line, Range } from '@codemirror/state';
import {
  Decoration,
  Direction,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { alertToneOf } from '@tidynotebook/markdown';
import { gripPointerQuery } from './editor-theme.ts';
import { footnoteLabelNode } from './footnote-syntax.ts';
import type { PreviewRange } from './live-preview/canvas.ts';
import { alertMarkerAt } from './live-preview/quotes.ts';
import { unspelledNodes } from './spell-check.ts';

/** The blocks of Unicode whose letters run from right to left. */
const rightToLeft =
  /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/** Whether a text has a sign of a script that runs from right to left. */
export const hasRightToLeft = (text: string): boolean => rightToLeft.test(text);

/** The blocks that hold no prose, and the table, whose cells state their own. */
const plainBlocks: ReadonlySet<string> = new Set([
  'Frontmatter',
  'FencedCode',
  'CodeBlock',
  'HTMLBlock',
  'MathBlock',
  'Table',
]);

const isPlainBlock = ({ name }: SyntaxNode): boolean => plainBlocks.has(name);

/** Whether the letters of a node are notation, which says no direction. */
const isNotation = ({ name }: SyntaxNode): boolean =>
  name === 'TaskMarker' ||
  name === footnoteLabelNode ||
  unspelledNodes.has(name);

/** The outermost node around a place that the test accepts, or null. */
function outermost(
  state: EditorState,
  position: number,
  accepts: (node: SyntaxNode) => boolean,
  side: -1 | 1 = 1,
): SyntaxNode | null {
  let found: SyntaxNode | null = null;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(position, side);
  for (; node !== null; node = node.parent) if (accepts(node)) found = node;
  return found;
}

const isQuote = ({ name }: SyntaxNode): boolean => name === 'Blockquote';

/** Whether the text of a line is the marker of an alert, which is notation. */
function isAlertMarker(state: EditorState, { from, text }: Line): boolean {
  const marker = text.replace(/^[\s>]*/, '');
  if (alertToneOf(marker) === null) return false;
  const start = from + text.length - marker.length;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(start, 1);
  while (node !== null && !isQuote(node)) node = node.parent;
  return (
    node !== null &&
    alertMarkerAt(state.doc, node.from, node.to)?.from === start
  );
}

/** Whether the first letter of a range runs from right to left. */
export function startsRightToLeft(
  state: EditorState,
  { from, to }: PreviewRange,
): boolean {
  let line = state.doc.lineAt(from);
  for (;;) {
    const text = state.sliceDoc(line.from, Math.min(line.to, to));
    const letters = /\p{L}/gu;
    letters.lastIndex = Math.max(0, from - line.from);
    for (
      let letter = isAlertMarker(state, line) ? null : letters.exec(text);
      letter !== null;
      letter = letters.exec(text)
    ) {
      const notation = outermost(state, line.from + letter.index, isNotation);
      if (notation === null) return hasRightToLeft(letter[0]);
      letters.lastIndex = Math.max(letters.lastIndex, notation.to - line.from);
    }
    if (line.to >= to) return false;
    line = state.doc.lineAt(line.to + 1);
  }
}

/** The quote or the line at a position, which can start out of view. */
const blockAt = (state: EditorState, position: number): PreviewRange =>
  outermost(state, position, isQuote) ?? state.doc.lineAt(position);

/**
 * The starts of the visible lines that run from right to left, in order.
 *
 * A quote is one block with one bar at its side, so all its lines take the
 * direction of its first letter.
 */
export function rightToLeftLines(
  state: EditorState,
  visible: readonly PreviewRange[],
): readonly number[] {
  if (
    !visible.some(
      ({ from, to }) =>
        hasRightToLeft(state.sliceDoc(from, to)) ||
        startsRightToLeft(state, blockAt(state, from)),
    )
  )
    return [];
  const starts = new Set<number>();
  const quotes = new Map<number, boolean>();
  const isQuoteRightToLeft = (quote: SyntaxNode): boolean => {
    const known = quotes.get(quote.from);
    if (known !== undefined) return known;
    const answer = startsRightToLeft(state, quote);
    quotes.set(quote.from, answer);
    return answer;
  };
  for (const { from, to } of visible)
    for (let at = from; at <= to;) {
      const line = state.doc.lineAt(at);
      at = line.to + 1;
      const text =
        line.from + (line.text.length - line.text.trimStart().length);
      // The first line of a block in a quote or in a list starts with the mark
      // of the quote or of the list, so the end of the line names the block.
      const end = line.from + line.text.trimEnd().length;
      if (outermost(state, end, isPlainBlock, -1) !== null) continue;
      const quote = outermost(state, text, isQuote);
      const isRightToLeft =
        quote === null
          ? hasRightToLeft(line.text) && startsRightToLeft(state, line)
          : isQuoteRightToLeft(quote);
      if (isRightToLeft) starts.add(line.from);
    }
  return [...starts];
}

/** The side of the screen where the text of a line starts at a position. */
export type StartEdge = {
  readonly top: number;
  readonly bottom: number;
  readonly x: number;
  readonly isRightToLeft: boolean;
};

export function startEdge(
  view: EditorView,
  position: number,
): StartEdge | null {
  const box = view.coordsAtPos(position, 1);
  if (box === null) return null;
  const { top, bottom } = box;
  const { node: shown } = view.domAtPos(position, 1);
  const sources = Array.from(
    (shown instanceof Element ? shown : shown.parentElement)
      ?.closest('.cm-line')
      ?.querySelectorAll('.cm-np-hang-source') ?? [],
    (source) => source.getBoundingClientRect(),
  );
  if (view.textDirectionAt(position) === Direction.LTR)
    return {
      top,
      bottom,
      x: Math.min(box.left, ...sources.map(({ left }) => left)),
      isRightToLeft: false,
    };
  // CodeMirror gives the left edge of a drawn marker in both directions.
  const { node, offset } = view.domAtPos(position, 1);
  const marker = node.childNodes[offset];
  const x =
    marker instanceof Element
      ? marker.getBoundingClientRect().right
      : box.right;
  return {
    top,
    bottom,
    x: Math.max(x, ...sources.map(({ right }) => right)),
    isRightToLeft: true,
  };
}

/** The left edge of a control that stands before the start of a line. */
export const beforeStart = (
  { x, isRightToLeft }: StartEdge,
  width: number,
): number => (isRightToLeft ? x : x - width);

const rightToLeftLine = Decoration.line({ attributes: { dir: 'rtl' } });

function lineDecorations({ state, visibleRanges }: EditorView): DecorationSet {
  const lines: Range<Decoration>[] = rightToLeftLines(state, visibleRanges).map(
    (start) => rightToLeftLine.range(start),
  );
  return Decoration.set(lines, true);
}

const directedLines = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = lineDecorations(view);
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = lineDecorations(update.view);
    }
  },
  { decorations: (value) => value.decorations },
);

/**
 * A line from right to left keeps the room for the grip of a list item and for
 * the fold arrow at the right, as the column does at the left.
 */
const startRoom = EditorView.baseTheme({
  [`@media ${gripPointerQuery}`]: {
    '.cm-line[dir="rtl"]': {
      maxWidth:
        'min(var(--container-note), 100% - var(--spacing-note-text-grip-edge) + var(--spacing-note-text-edge))',
    },
  },
});

/** Gives each line the direction of its text, for the caret and its keys too. */
export function textDirection(): Extension {
  return [EditorView.perLineTextDirection.of(true), directedLines, startRoom];
}
