import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { EditorSelection, EditorState } from '@codemirror/state';
import {
  encodeDocumentDelta,
  openDocumentSession,
  startDocument,
} from '@tidynotebook/note-document';
import { editorBinding } from '@tidynotebook/note-document/editor-bridge';
import { blockUnitAt, type BlockAction } from './block-actions.ts';
import { editingTransaction, wholeBlocksEvent } from './commands.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import { orderedListNumbering } from './list-numbering.ts';
import { tableGridEditing } from './table-grid.ts';

// A busy machine can end a time budget of the parser. The clock stands still.
mock.method(Date, 'now', () => 0);

/** A state whose caret is at `‸`, with the anchor of a range at `«`. */
function stateOf(source: string): EditorState {
  const doc = source.replace('‸', '').replace('«', '');
  const head = source.replace('«', '').indexOf('‸');
  const anchor = source.replace('‸', '').indexOf('«');
  return parsedWhole(
    EditorState.create({
      doc,
      selection: EditorSelection.single(anchor === -1 ? head : anchor, head),
      extensions: [noteMarkdown(), orderedListNumbering(), tableGridEditing()],
    }),
  );
}

function after(source: string, action: BlockAction): string | null {
  const state = stateOf(source);
  const spec = blockUnitAt(state)?.[action] ?? null;
  if (spec === null) return null;
  const { doc, selection } = state.update(
    editingTransaction({ ...spec, userEvent: wholeBlocksEvent }),
  ).state;
  const { head } = selection.main;
  return `${doc.sliceString(0, head)}‸${doc.sliceString(head)}`;
}

const taken = (source: string): readonly [string, string] | null => {
  const unit = blockUnitAt(stateOf(source));
  return unit === null ? null : [unit.noun, unit.text];
};

await test('a heading stands for its section, and another block for itself', () => {
  for (const [source, noun, text] of [
    ['# A\n\no‸ne\ntwo\n\nB\n', 'block', 'one\ntwo'],
    [
      '# A‸\n\none\n\n## B\n\ntwo\n\n# C\n',
      'section',
      '# A\n\none\n\n## B\n\ntwo',
    ],
    ['A‸\n===\none\n\nB\n===\n', 'section', 'A\n===\none'],
    ['> a\n> ‸\n> b\n\nc', 'block', '> a\n> \n> b'],
    ['```\na‸\n\nb\n```\nc', 'block', '```\na\n\nb\n```'],
    ['«one\n\n## B\ntwo‸\n\nthree', 'blocks', 'one\n\n## B\ntwo'],
    ['«one\n\n| a |\n| - |\n| b‸ |\n', 'blocks', 'one\n\n| a |\n| - |\n| b |'],
    ['---\ntags: a\n---\n«one\n\ntwo‸', 'blocks', 'one\n\ntwo'],
  ] as const)
    assert.deepEqual(taken(source), [noun, text], source);
});

await test('an item stands for all that is under it', () => {
  for (const [source, noun, text] of [
    ['- a‸\n  - b\n  c\n- d', 'item', '- a\n  - b\n  c'],
    ['- a\n  - b‸\n    - c\n- d', 'item', '- b\n  - c'],
    ['- a\n\n  more‸\n- d', 'item', '- a\n\n  more'],
    ['> 1. a\n> 2. b‸\n>    c', 'item', '2. b\n   c'],
    ['- «a\n- b‸\n- c', 'items', '- a\n- b'],
    ['- a\n  - «b\n- c‸\n- d', 'items', '- a\n  - b\n- c'],
  ] as const)
    assert.deepEqual(taken(source), [noun, text], source);
});

await test('a table, the front matter and an empty place are no block', () => {
  for (const source of [
    '| a |\n| - |\n| b‸ |\n',
    'one\n\n| «a |\n| - |\n| b‸ |\n',
    '---\ntags: a‸\n---\n\none',
    'one\n\n‸\n\ntwo',
    '- - a‸',
    '‸',
  ])
    assert.equal(blockUnitAt(stateOf(source)), null, source);
});

await test('a copy goes below, with the caret at the same place in it', () => {
  for (const [source, expected] of [
    ['o‸ne\n\ntwo', 'one\n\no‸ne\n\ntwo'],
    ['on‸e', 'one\n\non‸e'],
    ['# A‸\none\n# B', '# A\none\n\n# A‸\none\n# B'],
    ['- a‸\n- b', '- a\n- a‸\n- b'],
    ['- a\n\n- b‸', '- a\n\n- b\n\n- b‸'],
    ['1. a‸\n2. b\n', '1. a\n2. a‸\n3. b\n'],
    ['- a\n  - b‸\n- c', '- a\n  - b\n  - b‸\n- c'],
    ['> - a‸\n>\n> b', '> - a\n> - a‸\n>\n> b'],
    ['- [x] a‸', '- [x] a\n- [x] a‸'],
  ] as const)
    assert.equal(after(source, 'duplicate'), expected, source);
});

await test('a block with no end has no copy below it', () => {
  assert.equal(after('```\na‸', 'duplicate'), null);
  assert.equal(after('# A‸\n\n```\na', 'duplicate'), null);
  assert.equal(after('```\na‸', 'delete'), '‸');
});

await test('a deletion takes the blank lines of one side', () => {
  for (const [source, expected] of [
    ['one\n\ntw‸o\n\nthree\n', 'one\n\n‸three\n'],
    ['o‸ne\n\ntwo', '‸two'],
    ['one\n\nt‸wo\n', 'one‸\n'],
    ['o‸ne\n', '‸\n'],
    ['one\n```\na‸\n```\ntwo', 'one\n\n‸two'],
    ['one\n\n\n```\na‸\n```\ntwo', 'one\n\n\n‸two'],
    ['# A‸\n\none\n\n## B\ntwo\n\n# C\n', '‸# C\n'],
    ['o‸ne\n\n---\n\ntwo\n\n---\n', '\n‸---\n\ntwo\n\n---\n'],
    ['---\ntags: a\n---\n\no‸ne\n\ntwo', '---\ntags: a\n---\n\n‸two'],
    ['«one\n\n| a |\n| - |\n| b‸ |\n\ntwo', '‸two'],
  ] as const)
    assert.equal(after(source, 'delete'), expected, source);
});

await test('a deletion of an item keeps the list around it', () => {
  for (const [source, expected] of [
    ['- a‸\n  - b\n- c', '- ‸c'],
    ['- a\n- b‸', '- a‸'],
    ['1. a‸\n2. b\n3. c', '1. ‸b\n2. c'],
    ['- a\n  - b‸\n- c', '- a‸\n- c'],
    ['- a\n  - b‸\n  - c', '- a\n  - ‸c'],
    ['> one\n>\n> - a‸', '> one\n>‸'],
    ['> - a‸\n> - b', '> - ‸b'],
    ['one\n\n- a‸\n\ntwo', 'one\n\n‸two'],
    ['- «a\n- b‸\n- c', '- ‸c'],
  ] as const)
    assert.equal(after(source, 'delete'), expected, source);
});

await test('words that another person writes in a deleted block stay', () => {
  const source = 'one\n\nmilk and bread\n\ntwo';
  const start = startDocument(source);
  const mine = openDocumentSession(start);
  const theirs = openDocumentSession(start);
  editorBinding(theirs).text.insert(source.indexOf('bread'), 'fresh ');
  const state = stateOf('one\n\nmilk‸ and bread\n\ntwo');
  const spec = blockUnitAt(state)?.delete;
  assert.ok(spec);
  state.update(spec).changes.iterChanges((from, to, _start, _end, added) => {
    editorBinding(mine).text.delete(from, to - from);
    editorBinding(mine).text.insert(from, added.toString());
  });
  mine.applyRemote(encodeDocumentDelta(theirs.encode(), mine.stateVector()));
  theirs.applyRemote(encodeDocumentDelta(mine.encode(), theirs.stateVector()));
  assert.equal(mine.text(), 'one\n\nfresh two');
  assert.equal(theirs.text(), mine.text());
  mine.destroy();
  theirs.destroy();
});
