/**
 * The key of a Mac that deletes to the start of the row.
 *
 * The editor takes the row to start at the letter nearest to its left edge.
 * The hidden marks of a bold word or a link stand before that letter, and in an
 * item that wraps, the edge belongs to the marker of the first row. So this
 * command finds the row from the places of its letters. Where a row starts
 * inside a bold text or a link, the part before it keeps both of its marks.
 */
import { syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  Prec,
  findClusterBreak,
  type EditorState,
  type Extension,
  type SelectionRange,
} from '@codemirror/state';
import { EditorView, keymap, type Command } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { footnoteReferenceNode } from '../footnote-syntax.ts';
import { namesTarget } from '../link-target.ts';
import { inlineMathNode } from '../math-syntax.ts';
import { wikiLinkNode } from '../wiki-link-syntax.ts';
import { closingTag } from './html.ts';
import { shownText, type Span } from './marks.ts';

/** From this length, the editor can leave a part of a line undrawn. */
const longLine = 4000;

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

type Pair = Span & { readonly text: Span };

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
function pairsNear(state: EditorState, from: number, to: number): Pair[] {
  const { doc } = state;
  const pairs: Pair[] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter: ({ node }) => {
      if (
        pairNames.has(node.name) &&
        (node.name !== 'Link' || namesTarget(node))
      )
        pairs.push({
          from: node.from,
          to: node.to,
          text: shownText(doc, node),
        });
      for (const tag of node.getChildren('HTMLTag')) {
        const close = tag.from < to ? closingTag(doc, tag) : null;
        if (close !== null)
          pairs.push({
            from: tag.from,
            to: close.to,
            text: { from: tag.to, to: close.from },
          });
      }
    },
  });
  return pairs.sort((a, b) => b.from - a.from || a.to - b.to);
}

/** The start of the letter before `at`, which can have more than one unit. */
function letterBefore({ doc }: EditorState, at: number): number {
  const line = doc.lineAt(at);
  return at === line.from
    ? Math.max(0, at - 1)
    : line.from + findClusterBreak(line.text, at - line.from, false);
}

/** The start of the drawn picture or widget that holds `at`, or `at`. */
function beforeAtom(view: EditorView, at: number): number {
  let start = at;
  for (const rangesOf of view.state.facet(EditorView.atomicRanges))
    rangesOf(view).between(at, at, (from, to) => {
      if (from < at && at < to) start = Math.min(start, from);
    });
  return start;
}

type Deletion = Span & { readonly insert: string; readonly caret: number };

const plainDeletion = (from: number, to: number): Deletion => ({
  from,
  to,
  insert: '',
  caret: from,
});

/**
 * The deletion of `from` to `to` that leaves no mark without its partner.
 *
 * A construct that loses all of its text goes as a whole. One that keeps a part
 * keeps both marks. A caret in an opening mark edits that mark, so it deletes as
 * in plain text.
 */
function inPairs(state: EditorState, from: number, to: number): Deletion {
  const { doc } = state;
  let start = from;
  let end = to;
  let closing = '';
  let opening = '';
  for (const { from: first, to: last, text } of pairsNear(state, from, to)) {
    if (text.from === text.to) continue;
    const keepsStart = text.from < start;
    const keepsEnd = end < text.to;
    if (end <= text.from || start > text.to || (keepsStart && keepsEnd))
      continue;
    if (keepsStart) {
      closing += doc.sliceString(text.to, last);
      end = Math.max(end, last);
    } else {
      start = Math.min(start, first);
      if (keepsEnd) opening = doc.sliceString(first, text.from) + opening;
      else end = Math.max(end, last);
    }
  }
  // A mark beside a space on the side of its text is no mark.
  if (closing !== '') {
    const before = doc.sliceString(doc.lineAt(start).from, start);
    const space = before.slice(before.trimEnd().length);
    start -= space.length;
    closing += space;
  }
  const caret = start + closing.length;
  if (opening !== '') {
    const after = doc.sliceString(end, doc.lineAt(end).to);
    const space = after.slice(0, after.length - after.trimStart().length);
    end += space.length;
    opening = space + opening;
    if (space === '')
      return {
        from: start,
        to: end,
        insert: closing + opening,
        caret: caret + opening.length,
      };
  }
  const insert = closing + opening;
  return insert === doc.sliceString(start, end)
    ? plainDeletion(from, to)
    : { from: start, to: end, insert, caret };
}

function deletionAt(view: EditorView, range: SelectionRange): Deletion | null {
  const { state } = view;
  const { head } = range;
  const line = state.doc.lineAt(head);
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(head, -1);
    node !== null;
    node = node.parent
  )
    if (node.name === 'Table') return null;
  const start = rowStart(view, range);
  if (start === null || head === line.from) return null;
  // The caret stands at the start of its row.
  if (start === head)
    return plainDeletion(beforeAtom(view, letterBefore(state, head)), head);
  if (start > line.from) return inPairs(state, beforeAtom(view, start), head);
  // The editor keeps the indentation of a nested item, and so does this.
  const text = line.from + (/^[ \t]*/.exec(line.text)?.[0].length ?? 0);
  const isKept = view.moveToLineBoundary(range, false).head >= text;
  if (isKept && head <= text) return null;
  return inPairs(state, isKept ? text : line.from, head);
}

/** Where the editor itself deletes to. */
function edgeBefore(view: EditorView, range: SelectionRange): number {
  const edge = view.moveToLineBoundary(range, false).head;
  return beforeAtom(
    view,
    edge < range.head ? edge : letterBefore(view.state, range.head),
  );
}

/** Deletes from the caret to the start of the row that the person sees. */
export const deleteToRowStart: Command = (view) => {
  const { state } = view;
  if (state.readOnly) return false;
  let isOwn = false;
  const changes = state.changeByRange((range) => {
    const deletion = range.empty ? deletionAt(view, range) : null;
    isOwn ||= deletion !== null;
    const { from, to, insert, caret } =
      deletion ??
      plainDeletion(
        range.empty ? edgeBefore(view, range) : range.from,
        range.to,
      );
    return {
      changes: { from, to, insert },
      range: EditorSelection.cursor(caret, -1),
    };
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
