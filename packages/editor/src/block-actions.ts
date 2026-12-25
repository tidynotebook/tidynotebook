/**
 * Copies, duplicates or deletes the block that the caret stands in.
 *
 * A heading stands for its full section, and an item of a list for the item
 * with all that is under it. A selection stands for each block or item that it
 * touches. A table has its own menu, and the front matter is no block.
 *
 * An action reads the text at the moment that it runs. It takes away only the
 * text that this device has, so words that another person writes in the block at
 * the same time stay in the note.
 */
import { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState, TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import {
  blocksNode,
  isHeading,
  isList,
  isOpen,
  parseMs,
  sectionOf,
  selectedLines,
  spanOf,
} from './block-move.ts';
import { editingTransaction, wholeBlocksEvent } from './commands.ts';
import { asOwnStep } from './move-by-one.ts';
import { tableAt } from './table-grid.ts';

export type BlockAction = 'duplicate' | 'delete';

/** What a person reads for the text that an action takes. */
export type BlockNoun = 'section' | 'item' | 'items' | 'block' | 'blocks';

/** The text of an action, and the changes that it can make. */
export type BlockUnit = {
  readonly noun: BlockNoun;
  readonly from: number;
  readonly to: number;
  readonly text: string;
  /** What starts an item in place of these ones, or nothing for a block. */
  readonly mark: string;
  /** Null for a block with no end, which takes in all that follows. */
  readonly duplicate: TransactionSpec | null;
  readonly delete: TransactionSpec;
};

const isBlank = (text: string): boolean => /^[\s>]*$/.test(text);

/** The start of the text above the blank lines before a line. */
function endAbove({ doc }: EditorState, from: number): number | null {
  for (let at = doc.lineAt(from).number - 1; at > 0; at -= 1)
    if (doc.line(at).text.trim() !== '') return doc.line(at).to;
  return null;
}

/** The start of the first line with text after a line. */
function startBelow({ doc }: EditorState, to: number): number | null {
  for (let at = doc.lineAt(to).number + 1; at <= doc.lines; at += 1)
    if (doc.line(at).text.trim() !== '') return doc.line(at).from;
  return null;
}

/** The change that adds a copy, with the caret at the same place in it. */
function duplicateSpec(
  { selection }: EditorState,
  from: number,
  to: number,
  gap: string,
  text: string,
): TransactionSpec {
  const start = to + gap.length;
  const placeOf = (at: number): number =>
    start + Math.min(Math.max(at, from), to) - from;
  return {
    changes: { from: to, insert: gap + text },
    selection: {
      anchor: placeOf(selection.main.anchor),
      head: placeOf(selection.main.head),
    },
  };
}

function deleteSpec(
  from: number,
  to: number,
  insert: string,
  caret: number,
): TransactionSpec {
  return { changes: { from, to, insert }, selection: { anchor: caret } };
}

/** The change that removes whole blocks and the blank lines on one side. */
function deleteBlocksSpec(
  state: EditorState,
  from: number,
  to: number,
): TransactionSpec {
  const { doc } = state;
  const above = endAbove(state, from);
  const below = startBelow(state, to);
  if (below === null) {
    const start = above ?? from;
    return deleteSpec(start, to, '', start);
  }
  if (above === null) {
    // Three dashes that start a note open its front matter.
    const opens = from === 0 && /^---\s*$/.test(doc.lineAt(below).text);
    return deleteSpec(from, below, opens ? '\n' : '', from + (opens ? 1 : 0));
  }
  const hasBlankLine = (start: number, end: number): boolean =>
    doc.sliceString(start, end).split('\n').length > 2;
  if (hasBlankLine(above, from)) return deleteSpec(from, below, '', from);
  if (hasBlankLine(to, below))
    return deleteSpec(above, to, '', above + below - to);
  return deleteSpec(from, below, '\n', from + 1);
}

function blocksUnit(
  state: EditorState,
  first: SyntaxNode,
  last: SyntaxNode,
): BlockUnit {
  const isSection = isHeading(first) && first.from === last.from;
  const span = isSection ? sectionOf(state, first) : spanOf(state, first, last);
  const { from, to } = span;
  const text = state.doc.sliceString(from, to);
  return {
    noun: isSection ? 'section' : first.from === last.from ? 'block' : 'blocks',
    from,
    to,
    text,
    mark: '',
    duplicate: isOpen(state, span.last)
      ? null
      : duplicateSpec(state, from, to, '\n\n', text),
    delete: deleteBlocksSpec(state, from, to),
  };
}

/** The smallest list that holds the selected lines. */
function listAround(
  { doc }: EditorState,
  block: SyntaxNode,
  from: number,
  to: number,
): SyntaxNode | null {
  let found: SyntaxNode | null = null;
  const cursor = block.cursor();
  do {
    if (
      isList(cursor.node) &&
      doc.lineAt(cursor.from).from <= from &&
      doc.lineAt(cursor.to).to >= to
    )
      found = cursor.node;
  } while (cursor.next() && cursor.from <= to && cursor.from < block.to);
  return found;
}

/** The change that removes all items of a list, and so the list. */
function deleteOnlyItemsSpec(
  state: EditorState,
  list: SyntaxNode,
  from: number,
  to: number,
): TransactionSpec {
  if (list.parent?.name === 'Document')
    return deleteBlocksSpec(state, from, to);
  // The rest of the item or of the quote around the list keeps its lines.
  const above = endAbove(state, from);
  return above === null
    ? deleteSpec(from, Math.min(to + 1, state.doc.length), '', from)
    : deleteSpec(above, to, '', above);
}

/** The items of a list that the selected lines touch, or null for none. */
function itemsUnit(
  state: EditorState,
  list: SyntaxNode,
  start: number,
  end: number,
): BlockUnit | null {
  const { doc } = state;
  const items = list.getChildren('ListItem');
  const lineStart = (node: SyntaxNode): number => doc.lineAt(node.from).from;
  // The mark of a quote on an empty line can be a part of the item above it.
  const lineEnd = (node: SyntaxNode): number => {
    let line = doc.lineAt(node.to);
    while (line.from > node.from && isBlank(line.text))
      line = doc.line(line.number - 1);
    return line.to;
  };
  const textStart = (node: SyntaxNode): number =>
    Math.min(
      (node.getChild('ListMark')?.to ?? node.from) + 1,
      doc.lineAt(node.from).to,
    );
  // An item such as the inner one of `- - a` shares its line with another one.
  if (
    !items.every((item) => isBlank(doc.sliceString(lineStart(item), item.from)))
  )
    return null;
  const touched = items.filter(
    (item) => lineStart(item) <= end && lineEnd(item) >= start,
  );
  const first = touched[0];
  const last = touched.at(-1);
  if (first === undefined || last === undefined) return null;
  const from = lineStart(first);
  const to = lineEnd(last);
  const lead = doc.sliceString(from, first.from);
  const text = doc.sliceString(from, to);
  // The marks of a quote stand between the items of its list.
  const above = items[items.indexOf(first) - 1];
  const below = items[items.indexOf(last) + 1];
  const beside =
    below !== undefined
      ? doc.sliceString(to, lineStart(below))
      : above !== undefined
        ? doc.sliceString(lineEnd(above), from)
        : '\n';
  return {
    noun: touched.length === 1 ? 'item' : 'items',
    from,
    to,
    text: text
      .split('\n')
      .map((line) => (line.startsWith(lead) ? line.slice(lead.length) : line))
      .join('\n'),
    mark: `${doc.sliceString(from, first.getChild('ListMark')?.to ?? first.from)} `,
    duplicate: duplicateSpec(state, from, to, beside, text),
    delete:
      below !== undefined
        ? deleteSpec(
            from,
            lineStart(below),
            '',
            from + textStart(below) - lineStart(below),
          )
        : above !== undefined
          ? deleteSpec(lineEnd(above), to, '', lineEnd(above))
          : deleteOnlyItemsSpec(state, list, from, to),
  };
}

/** What an action takes where the caret or the selection stands, or null. */
export function blockUnitAt(state: EditorState): BlockUnit | null {
  const tree = ensureSyntaxTree(state, state.doc.length, parseMs);
  if (tree === null) return null;
  const [start, end] = selectedLines(state);
  const table = tableAt(state, start.to);
  if (table !== null && table.from === tableAt(state, end.to)?.from)
    return null;
  const first = blocksNode(tree).childAfter(start.from);
  if (first === null || first.from > end.to) return null;
  let last = first;
  while (last.nextSibling !== null && last.nextSibling.from <= end.to)
    last = last.nextSibling;
  const list =
    first.from === last.from
      ? listAround(state, first, start.from, end.to)
      : null;
  return list === null
    ? blocksUnit(state, first, last)
    : itemsUnit(state, list, start.from, end.to);
}

/** Runs one action as an undo step of its own, and answers what it changed. */
export function runBlockAction(
  view: EditorView,
  action: BlockAction,
): BlockNoun | null {
  if (view.composing || view.state.readOnly) return null;
  const unit = blockUnitAt(view.state);
  const spec = unit?.[action] ?? null;
  if (unit === null || spec === null) return null;
  const { doc } = view.state;
  asOwnStep(view.state, () =>
    view.dispatch(editingTransaction({ ...spec, userEvent: wholeBlocksEvent })),
  );
  view.focus();
  // A closed section opens at the first try, and its text stays.
  return view.state.doc.eq(doc) ? null : unit.noun;
}
