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
import { ensureSyntaxTree, language, syntaxTree } from '@codemirror/language';
import {
  countColumn,
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type Line,
  type TransactionSpec,
} from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';
import { wholeBlocksEvent } from './commands.ts';
import { footnoteDefinitionNode } from './footnote-syntax.ts';
import { headingLevel } from './heading-text.ts';
import { mathBlockNode, mathMarkNode } from './math-syntax.ts';

/** Whole lines of the note, with the blocks at the two ends. */
export type Span = {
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

/** The node that holds the blocks. The front matter stands beside it. */
export function blocksNode(tree: Tree): SyntaxNode {
  return tree.topNode.getChild('Document') ?? tree.topNode;
}

const noBreaks = { before: false, between: false, after: false } as const;

export const isHeading = (node: SyntaxNode): boolean =>
  headingLevel(node.name) > 0;

export function spanOf(
  state: EditorState,
  first: SyntaxNode,
  last = first,
): Span {
  let end = state.doc.lineAt(last.to);
  while (end.from > last.from && end.text.trim() === '')
    end = state.doc.line(end.number - 1);
  return { from: state.doc.lineAt(first.from).from, to: end.to, first, last };
}

/** The lines of the main selection. A selection of whole lines ends before. */
export function selectedLines(state: EditorState): readonly [Line, Line] {
  const { from, to, empty } = state.selection.main;
  const first = state.doc.lineAt(from);
  const last = state.doc.lineAt(to);
  return !empty && to === last.from && last.number > first.number
    ? [first, state.doc.line(last.number - 1)]
    : [first, last];
}

/** The section that a heading starts, up to the next one of its level. */
export function sectionOf(state: EditorState, heading: SyntaxNode): Span {
  const level = headingLevel(heading.name);
  // A cursor, because the section of a title can be a whole long note.
  const cursor = heading.cursor();
  while (cursor.nextSibling()) {
    const next = headingLevel(cursor.name);
    if (next > 0 && next <= level)
      return spanOf(state, heading, cursor.node.prevSibling ?? heading);
  }
  return spanOf(state, heading, heading.parent?.lastChild ?? heading);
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
export function isOpen(state: EditorState, node: SyntaxNode): boolean {
  if (node.name === 'FencedCode')
    return node.getChildren('CodeMark').length < 2;
  if (node.name === mathBlockNode)
    return node.getChildren(mathMarkNode).length < 2;
  if (!/^(?:HTML|Comment|ProcessingInstruction)/.test(node.name)) return false;
  const text = state.doc.sliceString(node.from, node.to);
  const ends: readonly (readonly [RegExp, RegExp])[] = [
    [
      /^\s*<(?:script|pre|style|textarea)\b/i,
      /<\/(?:script|pre|style|textarea)>/i,
    ],
    [/^\s*<!--/, /-->/],
    [/^\s*<\?/, /\?>/],
    [/^\s*<!\[CDATA\[/, /\]\]>/],
    [/^\s*<![a-z]/i, />/],
  ];
  return ends.some(([start, end]) => start.test(text) && !end.test(text));
}

/** Whether two blocks stay two blocks with no blank line between them. */
export function standApart(left: SyntaxNode, right: SyntaxNode): boolean {
  // Only an empty line ends most HTML blocks.
  if (left.name === 'HTMLBlock') return false;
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

export const isList = (node: SyntaxNode): boolean =>
  node.name === 'BulletList' || node.name === 'OrderedList';

/** The column from which a list or a footnote takes in the block below it. */
function takesFrom({ doc }: EditorState, node: SyntaxNode): number {
  if (node.name === footnoteDefinitionNode) return 4;
  const item = isList(node) ? node.lastChild : null;
  if (item === null) return Infinity;
  const { text } = doc.lineAt(item.from);
  const [, marker = '', space = ''] =
    /^(\s*(?:[-*+]|\d+[.)]))(\s*)/.exec(text) ?? [];
  // More than four spaces after the marker are the indent of code in the item.
  const isPlain = space !== '' && space.length <= 4 && marker + space !== text;
  return countColumn(isPlain ? marker + space : `${marker} `, 4);
}

function indentOf({ doc }: EditorState, node: SyntaxNode): number {
  return countColumn(/^\s*/.exec(doc.lineAt(node.from).text)?.[0] ?? '', 4);
}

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
    isCut = false,
  ): boolean => {
    if (left === null || right === null) return false;
    if (indentOf(state, right) >= takesFrom(state, left)) allowed = false;
    return isCut || (gap.split('\n').length < 3 && !standApart(left, right));
  };
  const breaks = {
    before: needsBreak(
      before,
      lower.first,
      before === null
        ? ''
        : doc.sliceString(spanOf(state, before).to, upper.from),
      cutAbove,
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
        : doc.sliceString(lower.to, doc.lineAt(after.from).from),
      cutBelow,
    ),
  };
  return allowed ? { upper, lower, up, breaks } : null;
}

/** Whether the selection holds some items of a list and not the whole list. */
export function inPartOfList(state: EditorState): boolean {
  const [start, end] = selectedLines(state);
  const list = blocksNode(syntaxTree(state)).childAfter(start.from);
  if (list === null || !isList(list)) return false;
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
  const move = moveIn(state, up, blocksNode(tree));
  // The parser has not read the end of this block or section yet.
  return move?.lower.last.nextSibling === null && tree.length < state.doc.length
    ? null
    : move;
}

function inOrder(
  state: EditorState,
  unit: Span,
  beside: Span,
  up: boolean,
): BlockMove | null {
  return up
    ? swapBlocks(state, beside, unit, up)
    : swapBlocks(state, unit, beside, up);
}

/** The move of the lines of a span by one line inside `top` to `foot`. */
function lineMoveIn(
  { doc }: EditorState,
  lines: Span,
  up: boolean,
  { top, foot }: { readonly top: number; readonly foot: number },
): BlockMove | null {
  const at = up
    ? doc.lineAt(lines.from).number - 1
    : doc.lineAt(lines.to).number + 1;
  if (at < top || at > foot) return null;
  const { from, to } = doc.line(at);
  const other = { ...lines, from, to };
  return {
    upper: up ? other : lines,
    lower: up ? lines : other,
    up,
    breaks: noBreaks,
  };
}

/** The lines of code in a fence, when the span lies between its marks. */
function codeAround(
  state: EditorState,
  lines: Span,
): { readonly top: number; readonly foot: number } | null {
  if (lines.first.name !== 'FencedCode') return null;
  const block = spanOf(state, lines.first);
  const top = state.doc.lineAt(block.from).number + 1;
  const foot =
    state.doc.lineAt(block.to).number - (isOpen(state, lines.first) ? 0 : 1);
  return state.doc.lineAt(lines.from).number >= top &&
    state.doc.lineAt(lines.to).number <= foot
    ? { top, foot }
    : null;
}

function moveIn(
  state: EditorState,
  up: boolean,
  note: SyntaxNode,
): BlockMove | null {
  const { doc } = state;
  const [start, end] = selectedLines(state);
  const first = note.childAfter(start.from);
  if (first === null || first.from > end.to) return null;
  let last = first;
  while (last.nextSibling !== null && last.nextSibling.from <= end.to)
    last = last.nextSibling;
  const isOneBlock = last.from === first.from;

  if (isOneBlock && isHeading(first)) {
    const section = sectionOf(state, first);
    const beside = sectionBeside(state, section, up);
    return beside === null ? null : inOrder(state, section, beside, up);
  }

  const block = spanOf(state, first, last);
  // A selection can start above the paragraph, or end below it.
  const lines = {
    from: Math.max(start.from, block.from),
    to: Math.min(end.to, block.to),
    first,
    last,
  };
  const code = isOneBlock ? codeAround(state, lines) : null;
  if (code !== null) return lineMoveIn(state, lines, up, code);
  const isText = isOneBlock && first.name === 'Paragraph';
  if (isText) {
    const inside = lineMoveIn(state, lines, up, {
      top: doc.lineAt(block.from).number,
      foot: doc.lineAt(block.to).number,
    });
    if (inside !== null) return inside;
  }

  const beside = up ? first.prevSibling : last.nextSibling;
  return beside === null
    ? null
    : inOrder(state, isText ? lines : block, spanOf(state, beside), up);
}

/** The time that an action can wait for the parser in a very long note. */
export const parseMs = 200;

/** The most text that the tools check, because they ask at each key press. */
const maxCheckedLength = 8192;

/** The parts of the text after a move, in their new order. */
function movedParts({ doc }: EditorState, { upper, lower, breaks }: BlockMove) {
  const line = (needed: boolean): string => (needed ? '\n' : '');
  return {
    before: line(breaks.before),
    lower: doc.sliceString(lower.from, lower.to),
    gap: doc.sliceString(upper.to, lower.from) + line(breaks.between),
    upper: doc.sliceString(upper.from, upper.to),
    after: line(breaks.after),
  };
}

/**
 * The blocks from one block on for a comparison, without the paragraphs, which
 * a line can leave or join. Two lists that meet become one, so lists count
 * once.
 */
function blocksFrom(start: SyntaxNode | null, to = Infinity): string {
  const names: string[] = [];
  for (let node = start; node && node.from < to; node = node.nextSibling)
    if (node.name !== 'Paragraph') names.push(node.name);
  return names
    .sort()
    .filter((name, at) => !name.endsWith('List') || name !== names[at - 1])
    .join(' ');
}

/**
 * Whether a move keeps each block there, and the two beside it, what it is.
 * It parses the text of these blocks alone, or answers `null` when that text
 * is longer than `maxLength`.
 */
function keepsBlocks(
  state: EditorState,
  move: BlockMove,
  maxLength = Infinity,
): boolean | null {
  const parser = state.facet(language)?.parser;
  const { upper, lower } = move;
  const start = upper.first.prevSibling ?? upper.first;
  const end = lower.last.nextSibling ?? lower.last;
  const { from } = spanOf(state, start);
  const { to } = spanOf(state, end);
  if (parser === undefined || to - from > maxLength) return null;
  const parts = movedParts(state, move);
  // Three dashes open front matter only at the start of the note.
  const text = [
    from === 0 ? '' : '\n',
    state.doc.sliceString(from, upper.from),
    parts.before,
    parts.lower,
    parts.gap,
    parts.upper,
    parts.after,
    state.doc.sliceString(lower.to, to),
  ].join('');
  const moved = blocksNode(parser.parse(text)).firstChild;
  return blocksFrom(moved) === blocksFrom(start, to);
}

/** Whether the caret or the selection can move up or down, for the tools. */
export function canMoveBlock(state: EditorState, up: boolean): boolean {
  const move = blockMoveOf(state, up, syntaxTree(state));
  return move !== null && keepsBlocks(state, move, maxCheckedLength) !== false;
}

/**
 * The transaction of a move.
 *
 * The smaller of the two parts leaves and enters, whichever part the person
 * moves, so another device receives a small change for a long section too.
 */
export function blockMoveSpec(
  state: EditorState,
  up: boolean,
): TransactionSpec | null {
  const tree = ensureSyntaxTree(state, state.doc.length, parseMs);
  const move = blockMoveOf(state, up, tree ?? syntaxTree(state));
  if (move === null || keepsBlocks(state, move) === false) return null;
  const { upper, lower } = move;
  const parts = movedParts(state, move);
  const lengthOf = ({ from, to }: Span): number => to - from;
  const changes: ChangeSpec[] =
    lengthOf(lower) < lengthOf(upper)
      ? [
          { from: upper.from, insert: parts.before + parts.lower + parts.gap },
          { from: upper.to, to: lower.to, insert: parts.after },
        ]
      : [
          { from: upper.from, to: lower.from, insert: parts.before },
          { from: lower.to, insert: parts.gap + parts.upper + parts.after },
        ];
  const set = state.changes(changes);

  const lowerPlace = upper.from + parts.before.length;
  const upperPlace = lowerPlace + lengthOf(lower) + parts.gap.length;
  const [unit, unitPlace, beside, besidePlace] = up
    ? [lower, lowerPlace, upper, upperPlace]
    : [upper, upperPlace, lower, lowerPlace];
  // A selection of whole lines ends after the line break of the last one.
  const inUnit = (at: number): number =>
    Math.min(
      unitPlace + Math.min(Math.max(at, unit.from), unit.to + 1) - unit.from,
      set.newLength,
    );
  const placeOf = (at: number): number => {
    if (at >= beside.from && at <= beside.to)
      return besidePlace + at - beside.from;
    if (at < upper.from) return at;
    return at > lower.to ? at + set.newLength - set.length : inUnit(at);
  };
  const { main, mainIndex, ranges } = state.selection;
  return {
    changes: set,
    selection: EditorSelection.create(
      ranges.map((range) => {
        const place = range === main ? inUnit : placeOf;
        return EditorSelection.range(place(range.anchor), place(range.head));
      }),
      mainIndex,
    ),
    userEvent: wholeBlocksEvent,
  };
}
