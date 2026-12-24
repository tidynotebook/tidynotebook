import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { history, undo } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { canMoveBlock, inPartOfList } from './block-move.ts';
import { editingTransaction } from './commands.ts';
import { formatContextOf } from './format-context.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import { inMovableListItem } from './list-move.ts';
import { orderedListNumbering } from './list-numbering.ts';
import { keepsLineMove, moveByOneSpec } from './move-by-one.ts';
import { tableContextAt } from './table-context.ts';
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
      selection: { anchor: anchor === -1 ? head : anchor, head },
      extensions: [
        noteMarkdown(),
        orderedListNumbering(),
        tableGridEditing(),
        history({ newGroupDelay: 0 }),
      ],
    }),
  );
}

function shown(state: EditorState): string {
  const { anchor, head } = state.selection.main;
  const text = state.doc.toString();
  const withHead = `${text.slice(0, head)}‸${text.slice(head)}`;
  return anchor === head
    ? withHead
    : `${withHead.slice(0, anchor)}«${withHead.slice(anchor)}`;
}

function moved(source: string, up: boolean): string | null {
  const state = stateOf(source);
  const spec = moveByOneSpec(state, up);
  return spec === null
    ? null
    : shown(state.update(editingTransaction(spec)).state);
}

/** Checks a move down, and that a move up gives the first text again. */
function movesBothWays(above: string, below: string): void {
  assert.equal(moved(above, false), below);
  assert.equal(moved(below, true), above);
}

await test('a heading takes its section past the section beside it', () => {
  movesBothWays(
    '# A\n\n## One‸\n\ntext\n\n### Deep\n\nmore\n\n## Two\n\nend',
    '# A\n\n## Two\n\nend\n\n## One‸\n\ntext\n\n### Deep\n\nmore',
  );
  movesBothWays('# A‸\n# B\ntext', '# B\ntext\n# A‸');
});

await test('a section does not leave the heading above it', () => {
  const note = '# A\n\n## One‸\n\ntext\n\n# B\n\n## Two';
  assert.equal(moved(note, true), null);
  assert.equal(moved(note, false), null);
  assert.equal(moved('intro\n\n# A‸\n\ntext', true), null);
});

await test('a block moves past its neighbour and keeps the caret', () => {
  movesBothWays('one‸\n\ntwo\n\nthree', 'two\n\none‸\n\nthree');
  movesBothWays(
    '| a |\n| - |\n\n> quo‸te\n> more\n\nend',
    '| a |\n| - |\n\nend\n\n> quo‸te\n> more',
  );
  movesBothWays('te‸xt\n\n- a\n- b', '- a\n- b\n\nte‸xt');
});

await test('a line moves among the lines of its paragraph, then out', () => {
  movesBothWays('one‸\ntwo\n\n# H', 'two\none‸\n\n# H');
  assert.equal(
    moved('two\none‸\n\n# H\n\nend', false),
    'two\n\n# H\n\none‸\n\nend',
  );
});

await test('a line of code stays in its fence, and the fence moves whole', () => {
  movesBothWays('```\na‸\nb\n```\n\ntext', '```\nb\na‸\n```\n\ntext');
  assert.equal(moved('```\nb\na‸\n```\n\ntext', false), null);
  movesBothWays('```‸\na\n```\n\ntext', 'text\n\n```‸\na\n```');
});

await test('two blocks that would join get a blank line between them', () => {
  assert.equal(moved('a\n# H‸\nb\n# I', false), 'a\n# I\n# H‸\nb');
  assert.equal(moved('a\n```\nx\n```‸\nb', true), '```\nx\n```‸\na\n\nb');
  assert.equal(
    moved('> q\n\n```‸\nx\n```\nb', false),
    '> q\n\nb\n```‸\nx\n```',
  );
});

await test('a move that changes what a block is does nothing', () => {
  for (const [source, up] of [
    ['text\n\n```‸\nopen', true],
    ['text\n\n<!-- op‸en', true],
    ['---\ntitle: a\n---\n\ntext‸', true],
    ['---\ntit‸le: a\n---\n\ntext', false],
    ['text\n\n---‸', true],
    ['- a\n\n# H\n\n    code‸', true],
    ['text‸\n2. two', false],
    ['only‸', true],
    ['only‸', false],
    ['‸', true],
  ] as const)
    assert.equal(moved(source, up), null, source);
});

await test('a row of a table moves among its rows, and its header moves it all', () => {
  const table = (rows: string): string => `| a   |\n| --- |\n${rows}\n\ntext`;
  movesBothWays(table('| 1‸   |\n| 2   |'), table('| 2   |\n| 1‸   |'));
  assert.equal(moved(table('| 1‸   |\n| 2   |'), true), null);
  assert.equal(moved(table('| 1   |\n| 2‸   |'), false), null);
  assert.equal(
    moved('| a‸   |\n| --- |\n| 1   |\n\ntext', false),
    'text\n\n| a‸   |\n| --- |\n| 1   |',
  );
});

await test('a block passes a table and stays out of its cells', () => {
  const table = '| Day | Place |\n| --- | --- |\n| 1 | Bern |';
  movesBothWays(`> quo‸te\n\n${table}`, `${table}\n\n> quo‸te`);
  movesBothWays(`te‸xt\n\n${table}\n\nend`, `${table}\n\nte‸xt\n\nend`);
  movesBothWays(`# A‸\n\n${table}\n\n# B`, `# B\n\n# A‸\n\n${table}`);
});

await test('a selection moves every block that it touches', () => {
  movesBothWays(
    'on«e\n\n> two‸\n\nthree\n\nfour',
    'three\n\non«e\n\n> two‸\n\nfour',
  );
});

await test('some items of a list move as lines, and a whole list as a block', () => {
  assert.equal(keepsLineMove(stateOf('- «a\n- b‸\n- c')), true);
  assert.equal(inPartOfList(stateOf('- «a\n- b‸\n\ntext')), false);
  assert.equal(moved('- «a\n- b‸\n\ntext', false), 'text\n\n- «a\n- b‸');
});

await test('the tools know where the block of the caret can go', () => {
  const places = (source: string) => {
    const { itemUp, itemDown } = formatContextOf(stateOf(source));
    return [itemUp, itemDown];
  };
  assert.deepEqual(places('one‸\n\ntwo'), [false, true]);
  assert.deepEqual(places('one\n\ntwo‸'), [true, false]);
  assert.deepEqual(places('# A\n\ntext\n\n# B‸'), [true, false]);
  assert.deepEqual(places('- a‸\n- b\n\ntext'), [false, true]);
  assert.deepEqual(places('text\n\n| a |\n| - |\n| 1‸ |'), [false, false]);
});

await test('one undo brings back the text and the selection', () => {
  const before = stateOf('one‸\n\ntwo');
  const spec = moveByOneSpec(before, false);
  assert.ok(spec !== null);
  let state = before.update(editingTransaction(spec)).state;
  undo({ state, dispatch: (transaction) => (state = transaction.state) });
  assert.equal(shown(state), 'one‸\n\ntwo');
});

await test('no move loses or changes a line of a note', () => {
  const pieces = [
    '# H',
    '## I',
    'text',
    'more text',
    '- a',
    '- b',
    '  - c',
    '1. d',
    '> q',
    '```',
    'code',
    '---',
    '| a |\n| - |\n| 1 |',
    '    pre',
    '$$',
    '<div>',
    '',
    '',
    '',
    '[^1]: note',
    '[ref]: /x',
    'Title\n===',
    '<!-- x',
    '-->',
  ];
  let seed = 11;
  const next = (below: number): number => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % below;
  };
  const lines = (text: string): readonly string[] =>
    text
      .replaceAll(/^( *)\d+\./gm, '$11.')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .sort();
  let moves = 0;
  for (let round = 0; round < 1500; round += 1) {
    const doc = Array.from(
      { length: 2 + next(9) },
      () => pieces[next(pieces.length)],
    ).join('\n');
    const at = next(doc.length + 1);
    const state = stateOf(`${doc.slice(0, at)}‸${doc.slice(at)}`);
    // An item of a list and a row of a table have their own moves.
    if (inMovableListItem(state) || tableContextAt(state, at).bodyRow) continue;
    const up = next(2) === 0;
    const spec = moveByOneSpec(state, up);
    if (spec === null) continue;
    moves += 1;
    assert.equal(canMoveBlock(state, up), true, JSON.stringify(doc));
    const after = state.update(editingTransaction(spec)).state;
    const label = JSON.stringify([doc, at, up, after.doc.toString()]);
    assert.deepEqual(lines(after.doc.toString()), lines(doc), label);
    const caret = after.doc.lineAt(after.selection.main.head);
    assert.equal(caret.text, state.doc.lineAt(at).text, label);
  }
  assert.ok(moves > 300, String(moves));
});
