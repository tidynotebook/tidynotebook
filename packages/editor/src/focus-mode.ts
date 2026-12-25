/**
 * Focus mode: the block of the caret reads as usual and the text around it is
 * quiet, and the line that a person writes stays in the middle of the screen.
 *
 * The other text takes the quiet text color of the palette and no opacity, so
 * it keeps its contrast in each theme. It is quiet only while the text has the
 * focus, so a person who only reads sees the note as usual.
 */
import { syntaxTree } from '@codemirror/language';
import {
  EditorState,
  type Extension,
  type Range,
  type Transaction,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { isTaskToggle } from './commands.ts';
import type { PreviewRange } from './live-preview/canvas.ts';

/** The block of the note at a position, or null on an empty line. */
function blockAround(
  state: EditorState,
  position: number,
  side: -1 | 1,
): PreviewRange | null {
  let block: SyntaxNode | null = null;
  let node: SyntaxNode = syntaxTree(state).resolve(position, side);
  // The outermost one counts: the properties hold a document of their own.
  for (; node.parent !== null; node = node.parent)
    if (node.parent.name === 'Document' && node.name !== 'Document')
      block = node;
  // The properties end after the line break of their last line.
  return block?.name === 'Frontmatter'
    ? { from: block.from, to: block.to - 1 }
    : block;
}

/** The lines that stay in the usual color: the blocks of the selection. */
export function focusedLines(state: EditorState): PreviewRange {
  const { from, to } = state.selection.main;
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(to);
  const starts = [
    blockAround(state, from, -1),
    blockAround(state, from, 1),
  ].flatMap((block) =>
    block !== null && block.from <= first.to && block.to >= first.from
      ? [block.from]
      : [],
  );
  const ends = [blockAround(state, to, -1), blockAround(state, to, 1)].flatMap(
    (block) =>
      block !== null && block.from <= last.to && block.to >= last.from
        ? [block.to]
        : [],
  );
  return {
    from: state.doc.lineAt(Math.min(first.from, ...starts)).from,
    to: Math.max(last.to, ...ends),
  };
}

const quietLine = Decoration.line({ class: 'cm-np-quiet' });

function quietLines(view: EditorView): DecorationSet {
  const { state } = view;
  const focused = focusedLines(state);
  const lines: Range<Decoration>[] = [];
  let read = -1;
  for (const { from, to } of view.visibleRanges)
    for (let at = Math.max(from, read + 1); at <= to; at = read + 1) {
      const line = state.doc.lineAt(at);
      if (line.to < focused.from || line.from > focused.to)
        lines.push(quietLine.range(line.from));
      read = line.to;
    }
  return Decoration.set(lines);
}

const quietText = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = quietLines(view);
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = quietLines(update.view);
    }
  },
  { decorations: (value) => value.decorations },
);

/**
 * Whether a transaction is text that a person writes or removes at the caret.
 *
 * A task box, the drag of an item and "Replace all" change text that can be far
 * from the caret, and the person keeps the place that they look at.
 */
export function isWriting(transaction: Transaction): boolean {
  if (
    !transaction.docChanged ||
    isTaskToggle(transaction) ||
    transaction.isUserEvent('input.replace.all') ||
    (transaction.isUserEvent('input.format') && !transaction.scrollIntoView)
  )
    return false;
  return transaction.isUserEvent('input') || transaction.isUserEvent('delete');
}

const writingLineInTheMiddle = EditorState.transactionExtender.of(
  (transaction) =>
    isWriting(transaction)
      ? {
          effects: EditorView.scrollIntoView(
            transaction.newSelection.main.head,
            { y: 'center' },
          ),
        }
      : null,
);

const contentClass = 'cm-np-focus-mode';

/** The parts of a quiet line that stand on a fill, which keep their color. */
export const partsOnAFill = [
  '.cm-ySelectionInfo',
  '.cm-np-task-mark',
  '.cm-np-task-mark *',
  '.cm-np-html-mark',
  '.cm-np-html-mark *',
];

// Two classes of one name outrank the color of each part of a line.
const quiet = '&.cm-focused .cm-np-quiet.cm-np-quiet';
const quietParts = partsOnAFill.map((part) => `:not(${part})`).join('');

const focusTheme = EditorView.baseTheme({
  [`${quiet}, ${quiet} ${quietParts}`]: { color: 'var(--notes-text-muted)' },
  // The last line can also stand in the middle.
  [`.cm-content.${contentClass}`]: { paddingBlockEnd: '45vh' },
});

export function inFocusMode(view: EditorView): boolean {
  return view.contentDOM.classList.contains(contentClass);
}

export function focusMode(enabled: boolean): Extension {
  return enabled
    ? [
        quietText,
        writingLineInTheMiddle,
        focusTheme,
        EditorView.contentAttributes.of({ class: contentClass }),
      ]
    : [];
}
