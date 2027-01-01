/**
 * The key of a Mac that deletes to the start of the row.
 *
 * The editor takes the row to start at the letter nearest to its left edge.
 * The hidden marks of a bold word or a link stand before that letter, and in an
 * item that wraps, the edge belongs to the marker of the first row. So this
 * command finds the row from the places of its letters. Where a row starts
 * inside a bold text or a link, the part before it keeps both of its marks.
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  Prec,
  findClusterBreak,
  type ChangeSpec,
  type EditorState,
  type Extension,
  type SelectionRange,
  type Text,
} from '@codemirror/state';
import { EditorView, keymap, type Command } from '@codemirror/view';
import type { SyntaxNode, Tree } from '@lezer/common';
import { footnoteReferenceNode } from '../footnote-syntax.ts';
import { namesTarget } from '../link-target.ts';
import { inlineMathNode } from '../math-syntax.ts';
import { wikiLinkNode } from '../wiki-link-syntax.ts';
import { closingTag } from './html.ts';
import { shownText, type Span } from './marks.ts';

/** From this length, the editor can leave a part of a line undrawn. */
const longLine = 4000;

/** How long a parse for this key can take. The editor itself stops at 20 ms. */
const parseMs = 200;

/** The start of the row of `range`, or `null` when the page does not show it. */
function rowStart(view: EditorView, range: SelectionRange): number | null {
  const { head, assoc } = range;
  const line = view.state.doc.lineAt(head);
  const drawn =
    line.length < longLine
      ? line
      : view.visibleRanges.find(({ from, to }) => from <= head && head <= to);
  // At the end of a line with two text directions, the editor gives the place
  // of another row, so the last letter states the row.
  const isAfterLetter = head > line.from && (assoc < 0 || head === line.to);
  const row = view.coordsAtPos(isAfterLetter ? head - 1 : head, 1);
  if (drawn === undefined || row === null) return null;
  const first = Math.max(line.from, drawn.from);
  let isKnown = true;
  const isAbove = (at: number): boolean => {
    const letter = view.coordsAtPos(at, 1);
    isKnown &&= letter !== null;
    return (
      letter !== null &&
      (letter.top + letter.bottom) / 2 < row.top &&
      letter.bottom < (row.top + row.bottom) / 2
    );
  };
  let start = head;
  let above = first - 1;
  for (let step = 1; start > first; step *= 2) {
    const at = Math.max(first, start - step);
    if (isAbove(at)) {
      above = at;
      break;
    }
    start = at;
  }
  while (start - above > 1) {
    const middle = Math.floor((start + above) / 2);
    if (isAbove(middle)) above = middle;
    else start = middle;
  }
  isKnown &&= start > first || first === line.from;
  return isKnown ? start : null;
}

type Pair = Span & {
  readonly name: string;
  readonly text: Span;
  readonly open: string;
  readonly close: string;
};

const pairNames = new Set([
  'Emphasis',
  'StrongEmphasis',
  'Strikethrough',
  'Highlight',
  'InlineCode',
  'Autolink',
  'Link',
  wikiLinkNode,
  inlineMathNode,
  footnoteReferenceNode,
]);

/** The constructs with a mark on each side near `from` to `to`, inner first. */
function pairsNear(tree: Tree, doc: Text, from: number, to: number): Pair[] {
  const pairs: Pair[] = [];
  const add = (name: string, first: number, last: number, text: Span) =>
    pairs.push({
      name,
      from: first,
      to: last,
      text,
      open: doc.sliceString(first, text.from),
      close: doc.sliceString(text.to, last),
    });
  tree.iterate({
    from,
    to,
    enter: ({ node }) => {
      if (
        pairNames.has(node.name) &&
        (node.name !== 'Link' || namesTarget(node))
      )
        add(node.name, node.from, node.to, shownText(doc, node));
      for (const tag of node.getChildren('HTMLTag')) {
        const close = tag.from < to ? closingTag(doc, tag) : null;
        if (close !== null)
          add(tag.name, tag.from, close.to, { from: tag.to, to: close.from });
      }
    },
  });
  return pairs.sort((a, b) => b.from - a.from || a.to - b.to);
}

/** Whether Markdown reads `name` from `from` to `to`. */
function isRead(tree: Tree, name: string, from: number, to: number): boolean {
  // A tag is a tag at each place.
  if (name === 'HTMLTag') return true;
  let node: SyntaxNode | null = tree.resolveInner(from, 1);
  while (node !== null && (node.name !== name || node.to !== to))
    node = node.parent;
  return node?.from === from;
}

type Deletion = { readonly changes: ChangeSpec; readonly caret: number };

const plainDeletion = (from: number, to: number): Deletion => ({
  changes: { from, to },
  caret: from,
});

/** The space before a text, also over the start of a quoted line. */
const leadingSpace = /^[^\S\n]*(?:\n[\s>]*)?/;

const hasSameMarks = (one?: Pair, other?: Pair): boolean =>
  one !== undefined && one.open === other?.open && one.close === other.close;

/**
 * The deletion of `from` to `to` that leaves no mark without its partner.
 *
 * A construct that loses all of its text goes as a whole. One that keeps a part
 * gets the lost mark again beside that part, and two parts with the same marks
 * become one. A caret in an opening mark edits that mark, so it deletes as in
 * plain text.
 */
function inPairs(
  state: EditorState,
  tree: Tree,
  from: number,
  to: number,
): Deletion {
  const { doc } = state;
  const hasText = (first: number, last: number): boolean =>
    first < last && doc.sliceString(first, last).trim() !== '';
  const line = doc.lineAt(from);
  // A line that gets empty ends the paragraph, and each construct in it.
  const isDivided = to === line.to && !hasText(line.from, from);
  let start = from;
  let end = to;
  const before: Pair[] = [];
  const after: Pair[] = [];
  let edited: Pair | undefined;
  for (const pair of pairsNear(tree, doc, from, to)) {
    const { text } = pair;
    if (text.from === to && from <= pair.from) edited = pair;
    if (end <= text.from || start > text.to || !hasText(text.from, text.to))
      continue;
    const keepsStart = hasText(text.from, start);
    const keepsEnd = hasText(end, text.to);
    if (keepsStart && keepsEnd && !isDivided) continue;
    if (keepsStart) before.push(pair);
    else start = Math.min(start, pair.from);
    if (keepsEnd) after.push(pair);
    else end = Math.max(end, pair.to);
  }
  while (!isDivided && hasSameMarks(before.at(-1), after.at(-1))) {
    before.pop();
    after.pop();
  }
  // The deleted opening mark at the caret leaves its partner for this part.
  if (after.length === 0 && hasSameMarks(before.at(-1), edited)) before.pop();

  /** Writes the lost marks, or takes away their partners in `bare`. */
  const write = (ended: Pair[], begun: Pair[], bare: Span[]) => {
    // A mark beside a space on the side of its text is no mark.
    const first = Math.min(start, ...ended.map((pair) => pair.from));
    const last = Math.max(end, ...begun.map((pair) => pair.to));
    const closeAt = first + doc.sliceString(first, start).trimEnd().length;
    const space = leadingSpace.exec(doc.sliceString(end, last));
    const openAt = end + (space?.[0].length ?? 0);
    const changes = state.changes([
      { from: closeAt, insert: ended.map((pair) => pair.close).join('') },
      { from: start, to: end },
      {
        from: openAt,
        insert: begun
          .map((pair) => pair.open)
          .reverse()
          .join(''),
      },
      ...bare,
    ]);
    const next = state.update({ changes }).state;
    const parsed = ensureSyntaxTree(
      next,
      next.doc.lineAt(changes.mapPos(last, 1)).to,
      parseMs,
    );
    let close = changes.mapPos(closeAt, -1);
    let open = changes.mapPos(openAt, 1);
    return {
      changes,
      caret: changes.mapPos(end, 1),
      isSame: next.doc.eq(doc),
      isValid:
        parsed === null ||
        (ended.every(({ name, from: at, close: mark }) =>
          isRead(parsed, name, changes.mapPos(at, 1), (close += mark.length)),
        ) &&
          begun.every(({ name, to: at, open: mark }) =>
            isRead(parsed, name, (open -= mark.length), changes.mapPos(at, -1)),
          )),
    };
  };
  let result = write(before, after, []);
  if (!result.isValid) {
    // The address of a link is never lost while a part of its text stays.
    const isLink = (pair: Pair): boolean => pair.open !== pair.close;
    result = write(before.filter(isLink), after.filter(isLink), [
      ...before
        .filter((pair) => !isLink(pair))
        .map((pair) => ({ from: pair.from, to: pair.text.from })),
      ...after
        .filter((pair) => !isLink(pair))
        .map((pair) => ({ from: pair.text.to, to: pair.to })),
    ]);
  }
  return result.isSame ? plainDeletion(from, to) : result;
}

function deletionAt(view: EditorView, range: SelectionRange): Deletion | null {
  const { state } = view;
  const { head } = range;
  const line = state.doc.lineAt(head);
  const tree = ensureSyntaxTree(state, line.to, parseMs) ?? syntaxTree(state);
  for (
    let node: SyntaxNode | null = tree.resolveInner(head, -1);
    node !== null;
    node = node.parent
  )
    if (node.name === 'Table') return null;
  const start = rowStart(view, range);
  if (start === null || head === line.from) return null;
  // The caret stands at the start of its row.
  if (start === head)
    return plainDeletion(
      line.from + findClusterBreak(line.text, head - line.from, false),
      head,
    );
  if (start > line.from) {
    const first = tree.resolveInner(start);
    return inPairs(
      state,
      tree,
      first.name === 'Escape' ? first.from : start,
      head,
    );
  }
  // The editor keeps the indentation of a nested item, and so does this.
  const text = line.from + (/^[ \t]*/.exec(line.text)?.[0].length ?? 0);
  const isKept = view.moveToLineBoundary(range, false).head >= text;
  if (isKept && head <= text) return null;
  return inPairs(state, tree, isKept ? text : line.from, head);
}

/** Deletes from the caret to the start of the row that the person sees. */
export const deleteToRowStart: Command = (view) => {
  const { state } = view;
  if (state.readOnly) return false;
  let isOwn = true;
  const changes = state.changeByRange((range) => {
    const { from, to } = range;
    const deletion = range.empty ? deletionAt(view, range) : null;
    isOwn &&= !range.empty || deletion !== null;
    const { changes, caret } = deletion ?? plainDeletion(from, to);
    return { changes, range: EditorSelection.cursor(caret, -1) };
  });
  if (!isOwn) return false;
  view.dispatch(
    state.update(changes, {
      scrollIntoView: true,
      userEvent: 'delete.backward',
    }),
  );
  return true;
};

/** Above the default keymap, which has a command for this key. */
export const rowDeletion: Extension = Prec.high(
  keymap.of([{ mac: 'Cmd-Backspace', run: deleteToRowStart }]),
);
