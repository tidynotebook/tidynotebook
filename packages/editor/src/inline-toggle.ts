/**
 * The change that sets and removes an inline mark, such as bold or a highlight.
 *
 * Markdown reads an inline mark inside one block only. A selection over more
 * blocks therefore gets a pair of marks around the text of each one.
 */
import { ensureSyntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  type ChangeSpec,
  type EditorState,
  type SelectionRange,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import type { SyntaxNode, SyntaxNodeRef, Tree } from '@lezer/common';
import { alertMarkerLength, joinsHighlight } from '@tidynotebook/markdown';
import { parseMs } from './block-move.ts';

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

type Span = { readonly from: number; readonly to: number };

/** The text that a selection has in each block. */
export type SelectedText = {
  readonly tree: Tree;
  /** The text of each block with no space, block mark or half a pair of marks. */
  readonly parts: readonly Span[];
  /** How many blocks the selection touches, also those with no text. */
  readonly blocks: number;
  /** Whether it is a piece of one block of code or of another source. */
  readonly isSource: boolean;
};

const holdsBlocks =
  /^(?:Document|Blockquote|BulletList|OrderedList|ListItem|FootnoteDefinition|TableHeader|TableRow)$/;
const holdsText = /^(?:Paragraph|Task|(?:ATX|Setext)Heading\d|TableCell)$/;
const isBlockMark = /Mark$|^(?:Footnote(?:Label|Blank)|TableDelimiter)$/;
const inlineMark = /^(?:Emphasis|Code|Strikethrough|Highlight)Mark$/;

const nodeOfMarker: Readonly<Record<InlineMarker, string>> = {
  '**': 'StrongEmphasis',
  '*': 'Emphasis',
  '`': 'InlineCode',
  '~~': 'Strikethrough',
  '==': 'Highlight',
};

const pairNodes: ReadonlySet<string> = new Set(Object.values(nodeOfMarker));

const isSpace = (text: string): boolean => /^\s$/.test(text);

/** The place of the text in one block, after its mark. */
function textOf(doc: Text, { from, to, node }: SyntaxNodeRef): Span {
  const { firstChild: first, lastChild: last } = node;
  let start = from;
  if (first?.name === 'TaskMarker') start = first.to;
  if (first?.name === 'HeaderMark' && first.from === from) start = first.to;
  if (node.parent?.name === 'Blockquote')
    start += alertMarkerLength(doc.sliceString(from, to));
  return {
    from: start,
    to: last?.name === 'HeaderMark' && last.from > start ? last.from : to,
  };
}

/** The inline mark that starts at a place, or that ends there. */
function markAt(tree: Tree, at: number, side: 1 | -1): SyntaxNode | null {
  const node = tree.resolveInner(at, side);
  return inlineMark.test(node.name) ? node : null;
}

/**
 * The span without the spaces and the quote marks at its ends, and without a
 * mark whose other half is outside. `null` when no text is left.
 */
function trimmed(doc: Text, tree: Tree, span: Span): Span | null {
  let { from, to } = span;
  const cuts = (at: number, side: 1 | -1): SyntaxNode | null => {
    const node = tree.resolveInner(at, side);
    if (node.name === 'QuoteMark') return node;
    const pair = inlineMark.test(node.name) ? node.parent : null;
    return pair !== null && (pair.from < from || pair.to > to) ? node : null;
  };
  while (from < to) {
    const start = isSpace(doc.sliceString(from, from + 1))
      ? from + 1
      : cuts(from, 1)?.to;
    if (start === undefined) break;
    from = start;
  }
  while (from < to) {
    const end = isSpace(doc.sliceString(to - 1, to))
      ? to - 1
      : cuts(to, -1)?.from;
    if (end === undefined) break;
    to = end;
  }
  return from < to ? { from, to } : null;
}

/** The text that a range selects in each block, or `null` with no tree. */
export function selectedText(
  state: EditorState,
  { from, to }: Span,
): SelectedText | null {
  const { doc } = state;
  const tree = ensureSyntaxTree(state, to, parseMs);
  if (tree === null) return null;
  const parts: (Span & { readonly isImage: boolean })[] = [];
  let blocks = 0;
  let isSource = false;
  tree.iterate({
    from,
    to,
    enter: (block) => {
      const { name } = block;
      if (block.from >= to || block.to <= from) return false;
      if (holdsBlocks.test(name)) return true;
      if (name === 'Table' && block.from <= from && block.to >= to) return true;
      if (isBlockMark.test(name)) return false;
      blocks += 1;
      if (!holdsText.test(name)) {
        isSource =
          name !== 'HorizontalRule' && (block.from < from || block.to > to);
        return false;
      }
      const text = textOf(doc, block);
      const part = trimmed(doc, tree, {
        from: Math.max(text.from, from),
        to: Math.min(text.to, to),
      });
      const child = block.node.firstChild;
      const isImage =
        child?.name === 'Image' &&
        child.from === block.from &&
        child.to === block.to;
      if (part !== null) parts.push({ ...part, isImage });
      return false;
    },
  });
  return blocks > 1
    ? {
        tree,
        parts: parts.filter(({ isImage }) => !isImage),
        blocks,
        isSource: false,
      }
    : { tree, parts, blocks, isSource };
}

/** The span inside the inline marks at both of its ends. */
function insideMarks(tree: Tree, { from, to }: Span): Span {
  for (let mark = markAt(tree, from, 1); mark !== null && mark.to < to;) {
    from = mark.to;
    mark = markAt(tree, from, 1);
  }
  for (let mark = markAt(tree, to, -1); mark !== null && mark.from > from;) {
    to = mark.from;
    mark = markAt(tree, to, -1);
  }
  return { from, to };
}

/** The pair of marks around this text, also with other marks between. */
function pairAround(tree: Tree, part: Span, name: string): SyntaxNode | null {
  const inside = insideMarks(tree, part);
  let node: SyntaxNode | null = tree.resolveInner(inside.from, 1);
  for (; node !== null && !holdsText.test(node.name); node = node.parent) {
    if (node.name !== name) continue;
    const text = insideMarks(tree, node);
    if (text.from <= inside.from && text.to >= inside.to) return node;
  }
  return null;
}

const withoutMarks = ({ firstChild, lastChild }: SyntaxNode): Span[] =>
  [firstChild, lastChild].flatMap((mark) =>
    mark === null ? [] : [{ from: mark.from, to: mark.to }],
  );

/**
 * Takes a text out of its pair of marks. When the pair is around more text,
 * the text before and the text after keep the mark.
 */
function outOfPair(
  doc: Text,
  tree: Tree,
  part: Span,
  pair: SyntaxNode,
): ChangeSpec[] {
  const [start, end] = withoutMarks(pair);
  if (start === undefined || end === undefined) return [];
  const inside = insideMarks(tree, part);
  const whole = insideMarks(tree, pair);
  let holder: SyntaxNode | null = tree.resolveInner(inside.from, 1);
  while (holder !== null && !pairNodes.has(holder.name)) holder = holder.parent;
  // Another pair between them would cross the new marks.
  if (holder?.from !== pair.from || holder.to !== pair.to) return [start, end];
  const before = doc.sliceString(whole.from, inside.from).trimEnd();
  const rest = doc.sliceString(inside.to, whole.to);
  const gap = rest.length - rest.trimStart().length;
  const mark = doc.sliceString(start.from, start.to);
  return [
    before === '' ? start : { from: whole.from + before.length, insert: mark },
    gap === rest.length ? end : { from: inside.to + gap, insert: mark },
  ];
}

/**
 * One pair of marks around the text, in place of the same marks in it. A pair
 * that is around only the start or the end of the text gets longer.
 */
function withMarks(tree: Tree, part: Span, marker: InlineMarker): ChangeSpec[] {
  const changes: ChangeSpec[] = [];
  let hasStart = false;
  let hasEnd = false;
  tree.iterate({
    ...part,
    enter: ({ name, from, to, node }) => {
      if (name !== nodeOfMarker[marker]) return;
      const [start, end] = withoutMarks(node);
      const isOpen = from < part.from && to > part.from;
      const isLonger = to > part.to && from < part.to;
      if (start === undefined || end === undefined || (isOpen && isLonger))
        return;
      hasStart ||= isOpen;
      hasEnd ||= isLonger;
      if (!isOpen) changes.push(start);
      if (!isLonger) changes.push(end);
    },
  });
  if (!hasStart) changes.push({ from: part.from, insert: marker });
  if (!hasEnd) changes.push({ from: part.to, insert: marker });
  return changes;
}

/** Sets the mark on the text of each block, or removes it when all have it. */
function toggleParts(
  state: EditorState,
  tree: Tree,
  selected: SelectionRange,
  parts: readonly Span[],
  marker: InlineMarker,
): Toggled {
  const found = parts.map((part) => ({
    part,
    pair: pairAround(tree, part, nodeOfMarker[marker]),
  }));
  const isSet = found.every(({ pair }) => pair !== null);
  const changes = state.changes(
    found.flatMap(({ part, pair }) => {
      if (pair === null) return withMarks(tree, part, marker);
      return isSet ? outOfPair(state.doc, tree, part, pair) : [];
    }),
  );
  const start = parts[0]?.from;
  const end = parts.at(-1)?.to;
  // The next press finds a mark that Markdown does not read only at the ends.
  const { from, to } = parts.length === 1 ? (parts[0] ?? selected) : selected;
  // Typed text replaces the selection, so it must hold both new marks or
  // neither. A mark that stays on the text beside the selection is not in it.
  const side = isSet || (from === start && to === end) ? 1 : -1;
  return {
    changes,
    range: EditorSelection.range(
      changes.mapPos(from, side),
      changes.mapPos(to, side === 1 ? -1 : 1),
    ),
  };
}

type Toggled = {
  readonly changes?: ChangeSpec;
  readonly range: SelectionRange;
};

/** Removes the marker that stands directly around a range or at its ends. */
function withoutMarker(
  { doc }: EditorState,
  { from, to }: SelectionRange,
  marker: InlineMarker,
): Toggled | null {
  const width = marker.length;
  const doubled = `${marker}${marker}`;
  const before = doc.sliceString(Math.max(0, from - width), from);
  const after = doc.sliceString(to, Math.min(doc.length, to + width));
  const wider =
    doc.sliceString(Math.max(0, from - width * 2), from) === doubled &&
    doc.sliceString(to, Math.min(doc.length, to + width * 2)) === doubled;
  if (before === marker && after === marker && !(width === 1 && wider))
    return {
      changes: [
        { from: from - width, to: from },
        { from: to, to: to + width },
      ],
      range: EditorSelection.range(from - width, to - width),
    };
  const inner = doc.sliceString(from, to);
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
  return null;
}

/** Toggles the marker at both ends of a range, whatever its text is. */
function toggleEnds(
  state: EditorState,
  range: SelectionRange,
  marker: InlineMarker,
): Toggled {
  const { from, to } = range;
  const width = marker.length;
  return (
    withoutMarker(state, range, marker) ?? {
      changes: [
        { from, insert: marker },
        { from: to, insert: marker },
      ],
      range: range.empty
        ? EditorSelection.cursor(from + width)
        : EditorSelection.range(from + width, to + width),
    }
  );
}

/**
 * Toggles one inline marker around the text of every selection range.
 *
 * A mark directly outside the text and a mark at both ends inside it are both
 * recognised, so bold applied to bold text removes it whether the selection
 * includes the stars or not. Italic on `**bold**` adds emphasis instead of
 * breaking the bold pair. Marks that Markdown does not read as a pair, such as
 * `**one **two`, go away in the same way.
 */
export function toggleInlineSpec(
  state: EditorState,
  marker: InlineMarker,
): TransactionSpec {
  // No highlight splits a word, so two carets in one word are one highlight.
  const ranges = marker === '==' ? withWholeWords(state) : state;
  return ranges.changeByRange((range): Toggled => {
    const text = range.empty ? null : selectedText(ranges, range);
    if (text === null || text.isSource)
      return toggleEnds(ranges, range, marker);
    const { tree, parts, blocks } = text;
    const isRead = markAt(tree, range.from, 1) ?? markAt(tree, range.from, -1);
    const loose =
      blocks === 1 && isRead === null
        ? withoutMarker(ranges, range, marker)
        : null;
    if (loose !== null) return loose;
    return parts.length === 0
      ? { range }
      : toggleParts(ranges, tree, range, parts, marker);
  });
}
