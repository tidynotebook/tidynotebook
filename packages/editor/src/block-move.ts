/**
 * Moves what the caret stands in, outside a list, by one place.
 *
 * - A heading takes its section along, and a section moves among the sections
 *   beside it, so no text changes the heading that it stands under.
 * - A line of a paragraph or of a code block moves among the lines there. The
 *   first and the last line of a paragraph go on past the next block. A line
 *   of code never leaves its block.
 * - Every other block, and each block of a selection, moves past its
 *   neighbour as a whole.
 *
 * Two blocks that meet in a move get a blank line between them where one
 * would take the other in. A move that would still change what a block is
 * does nothing, such as one that puts an open code fence above other text.
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type Line,
  type TransactionSpec,
} from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';
import { footnoteDefinitionNode } from './footnote-syntax.ts';
import { headingLevel } from './heading-text.ts';
import { mathBlockNode, mathMarkNode } from './math-syntax.ts';

/** Whole lines of the note, with the blocks at the two ends. */
type Span = {
  readonly from: number;
  readonly to: number;
  readonly first: SyntaxNode;
  readonly last: SyntaxNode;
};

/** Two neighbours that change places, and the one of them that moves. */
type BlockMove = {
  readonly upper: Span;
  readonly lower: Span;
  readonly up: boolean;
  /** Whether each new pair of neighbours needs one more line break. */
  readonly breaks: {
    readonly before: boolean;
    readonly between: boolean;
    readonly after: boolean;
  };
};

const noBreaks = { before: false, between: false, after: false } as const;

const isHeading = (node: SyntaxNode): boolean => headingLevel(node.name) > 0;

function spanOf(state: EditorState, first: SyntaxNode, last = first): Span {
  let end = state.doc.lineAt(last.to);
  while (end.from > last.from && end.text.trim() === '')
    end = state.doc.line(end.number - 1);
  return { from: state.doc.lineAt(first.from).from, to: end.to, first, last };
}

/** The lines of the main selection. A selection of whole lines ends before. */
function selectedLines(state: EditorState): readonly [Line, Line] {
  const { from, to, empty } = state.selection.main;
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(to);
  return !empty && to === last.from && last.number > first.number
    ? [first, state.doc.line(last.number - 1)]
    : [first, last];
}

/** The section that a heading starts, up to the next one of its level. */
function sectionOf(state: EditorState, heading: SyntaxNode): Span {
  const level = headingLevel(heading.name);
  let last = heading;
  for (let next = last.nextSibling; next !== null; next = next.nextSibling) {
    if (isHeading(next) && headingLevel(next.name) <= level) break;
    last = next;
  }
  return spanOf(state, heading, last);
}

function sectionBeside(
  state: EditorState,
  section: Span,
  up: boolean,
): Span | null {
  const level = headingLevel(section.first.name);
  let beside = up ? section.first.prevSibling : section.last.nextSibling;
  while (
    up &&
    beside !== null &&
    !(isHeading(beside) && headingLevel(beside.name) <= level)
  )
    beside = beside.prevSibling;
  return beside !== null && headingLevel(beside.name) === level
    ? sectionOf(state, beside)
    : null;
}

/** Whether a block has no end of its own, so it takes in all that follows. */
function isOpen(state: EditorState, node: SyntaxNode): boolean {
  if (node.name === 'FencedCode') return node.getChildren('CodeMark').length < 2;
  if (node.name === mathBlockNode)
    return node.getChildren(mathMarkNode).length < 2;
  if (!/^(?:HTML|Comment|ProcessingInstruction)/.test(node.name)) return false;
  const text = state.doc.sliceString(node.from, node.to);
  const ends: readonly (readonly [RegExp, RegExp])[] = [
    [/^\s*<(?:script|pre|style|textarea)\b/i, /<\/(?:script|pre|style|textarea)>/i],
    [/^\s*<!--/, /-->/],
    [/^\s*<\?/, /\?>/],
    [/^\s*<!\[CDATA\[/, /\]\]>/],
    [/^\s*<![a-z]/i, />/],
  ];
  return ends.some(([start, end]) => start.test(text) && !end.test(text));
}

/** Whether two blocks stay two blocks with no blank line between them. */
function standApart(left: SyntaxNode, right: SyntaxNode): boolean {
  return (
    left.name.startsWith('ATXHeading') ||
    right.name.startsWith('ATXHeading') ||
    [left.name, right.name].some(
      (name) => name === 'FencedCode' || name === mathBlockNode,
    ) ||
    left.name === 'HorizontalRule' ||
    (left.name === right.name &&
      (left.name === 'LinkReference' || left.name === footnoteDefinitionNode))
  );
}

const takesIndentedCode = new Set([
  'BulletList',
  'OrderedList',
  footnoteDefinitionNode,
]);

/** The move of two neighbouring spans, or null when it changes a block. */
function swapBlocks(
  state: EditorState,
  upper: Span,
  lower: Span,
  up: boolean,
): BlockMove | null {
  const { doc } = state;
  if (isOpen(state, lower.last)) return null;
  // Three dashes that start a note open its front matter.
  if (upper.from === 0 && /^---\s*$/.test(doc.lineAt(lower.from).text))
    return null;
  // A part of a paragraph has the rest of that paragraph beside it.
  const cutAbove =
    upper.first.name === 'Paragraph' &&
    upper.from > doc.lineAt(upper.first.from).from;
  const cutBelow =
    lower.last.name === 'Paragraph' &&
    lower.to < doc.lineAt(lower.last.to).from;
  const before = cutAbove ? upper.first : upper.first.prevSibling;
  const after = cutBelow ? lower.last : lower.last.nextSibling;
  let allowed = true;
  const needsBreak = (
    left: SyntaxNode | null,
    right: SyntaxNode | null,
    gap: string,
  ): boolean => {
    if (left === null || right === null) return false;
    if (right.name === 'CodeBlock' && takesIndentedCode.has(left.name))
      allowed = false;
    return gap.split('\n').length < 3 && !standApart(left, right);
  };
  const breaks = {
    before: needsBreak(
      before,
      lower.first,
      before === null
        ? ''
        : cutAbove
          ? '\n'
          : doc.sliceString(spanOf(state, before).to, upper.from),
    ),
    between: needsBreak(
      lower.last,
      upper.first,
      doc.sliceString(upper.to, lower.from),
    ),
    after: needsBreak(
      upper.last,
      after,
      after === null
        ? ''
        : cutBelow
          ? '\n'
          : doc.sliceString(lower.to, doc.lineAt(after.from).from),
    ),
  };
  return allowed ? { upper, lower, up, breaks } : null;
}

/** Whether the selection holds some items of a list and not the whole list. */
export function inPartOfList(state: EditorState): boolean {
  const [start, end] = selectedLines(state);
  const list = syntaxTree(state).topNode.childAfter(start.from);
  if (list === null || !/^(?:Bullet|Ordered)List$/.test(list.name)) return false;
  const span = spanOf(state, list);
  return span.from <= start.from && end.to <= span.to
    ? span.from < start.from || end.to < span.to
    : false;
}

/** The move of the caret or of the selection by one place, or null. */
function blockMoveOf(
  state: EditorState,
  up: boolean,
  tree: Tree,
): BlockMove | null {
  const move = moveIn(state, up, tree.topNode);
  // The parser has not read the end of this block or section yet.
  return move?.lower.last.nextSibling === null && tree.length < state.doc.length
    ? null
    : move;
}

/** Whether the caret or the selection can move up or down, for the tools. */
export function canMoveBlock(state: EditorState, up: boolean): boolean {
  return blockMoveOf(state, up, syntaxTree(state)) !== null;
}

function moveIn(
  state: EditorState,
  up: boolean,
  note: SyntaxNode,
): BlockMove | null {
  const { doc } = state;
  const [start, end] = selectedLines(state);
  const first = note.childAfter(start.from);
  if (first === null || first.from > end.to || first.name === 'Frontmatter')
    return null;
  let last = first;
  while (last.nextSibling !== null && last.nextSibling.from <= end.to)
    last = last.nextSibling;
  let unit = spanOf(state, first, last);

  if (last.from === first.from) {
    if (isHeading(first)) {
      unit = sectionOf(state, first);
      const beside = sectionBeside(state, unit, up);
      if (beside === null) return null;
      return up
        ? swapBlocks(state, beside, unit, up)
        : swapBlocks(state, unit, beside, up);
    }
    const lines = { from: start.from, to: end.to, first, last };
    const top = doc.lineAt(unit.from).number;
    const foot = doc.lineAt(unit.to).number;
    const code = first.name === 'FencedCode';
    const inCode =
      code &&
      start.number > top &&
      (end.number < foot || isOpen(state, first));
    if (inCode || first.name === 'Paragraph') {
      const beside = up ? start.number - 1 : end.number + 1;
      const inside = inCode
        ? beside > top && (beside < foot || isOpen(state, first))
        : beside >= top && beside <= foot;
      if (inside && beside <= doc.lines) {
        const { from, to } = doc.line(beside);
        const other = { from, to, first, last };
        return {
          upper: up ? other : lines,
          lower: up ? lines : other,
          up,
          breaks: noBreaks,
        };
      }
      if (inCode) return null;
      unit = lines;
    }
  }

  const beside = up ? first.prevSibling : last.nextSibling;
  if (beside === null || beside.name === 'Frontmatter') return null;
  const other = spanOf(state, beside);
  return up
    ? swapBlocks(state, other, unit, up)
    : swapBlocks(state, unit, other, up);
}

/** The time that a move can wait for the parser in a very long note. */
const parseMs = 200;

/** The transaction of a move. Only the moved text leaves and enters. */
export function blockMoveSpec(
  state: EditorState,
  up: boolean,
): TransactionSpec | null {
  const tree = ensureSyntaxTree(state, state.doc.length, parseMs);
  const move = blockMoveOf(state, up, tree ?? syntaxTree(state));
  if (move === null) return null;
  const { upper, lower, breaks } = move;
  const unit = up ? lower : upper;
  const { doc } = state;
  const line = (needed: boolean): string => (needed ? '\n' : '');
  const text = doc.sliceString(unit.from, unit.to);
  const gap = doc.sliceString(upper.to, lower.from) + line(breaks.between);
  const before = line(breaks.before);
  const after = line(breaks.after);
  const changes: ChangeSpec[] = up
    ? [
        { from: upper.from, insert: before + text + gap },
        { from: upper.to, to: lower.to, insert: after },
      ]
    : [
        { from: upper.from, to: lower.from, insert: before },
        { from: lower.to, insert: gap + text + after },
      ];
  const place =
    upper.from +
    before.length +
    (up ? 0 : lower.to - lower.from + gap.length);
  const set = state.changes(changes);
  const placeOf = (at: number): number =>
    at >= unit.from && at <= unit.to
      ? place + at - unit.from
      : set.mapPos(at, up ? 1 : -1);
  return {
    changes: set,
    selection: EditorSelection.create(
      state.selection.ranges.map(({ anchor, head }) =>
        EditorSelection.range(placeOf(anchor), placeOf(head)),
      ),
      state.selection.mainIndex,
    ),
  };
}
