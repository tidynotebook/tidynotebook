import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { history, undo } from '@codemirror/commands';
import { EditorSelection, EditorState } from '@codemirror/state';
import { withinParseLimits } from '@tidynotebook/markdown';
import { canMoveBlock, inPartOfList } from './block-move.ts';
import { editingTransaction } from './commands.ts';
import { formatContextOf } from './format-context.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import { gatedMarkdown, markdownGrammarOn } from './grammar-gate.ts';
import { documentHistory } from './history-controls.ts';
import { inMovableListItem } from './list-move.ts';
import { orderedListNumbering } from './list-numbering.ts';
import { asOwnStep, keepsLineMove, moveByOneSpec } from './move-by-one.ts';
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
        EditorState.allowMultipleSelections.of(true),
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

await test('a selection of whole lines stays on the lines that move', () => {
  assert.equal(moved('«one\n‸\ntwo\n\nend', false), 'two\n\n«one\n‸\nend');
  assert.equal(moved('«one\n‸\ntwo', false), 'two\n\n«one‸');
  assert.equal(
    moved('one\n\ntwo\n\n«three\n‸', true),
    'one\n\n«three\n‸\ntwo\n',
  );
  assert.equal(moved('«a\n‸b\nc', false), 'b\n«a\n‸c');
  assert.equal(moved('# B\n\n«# A\n‸\ntext', true), '«# A\n‸\ntext\n\n# B');
});

await test('a selection that starts above a paragraph moves only its lines', () => {
  for (const above of ['| a |\n| - |\n| 1 |', '- a', '> a'])
    assert.equal(
      moved(`${above}\n«\none‸\ntwo`, false),
      `${above}\n\ntwo\n«one‸`,
    );
  assert.equal(
    moved('---\ntitle: a\n«tags: [x]\n---\n\nfirst‸\nsecond', false),
    '---\ntitle: a\ntags: [x]\n---\n\nsecond\n«first‸',
  );
});

await test('the other carets stay in their text', () => {
  const doc = 'one\n\ntwo\n\nend';
  const state = stateOf(`‸${doc}`);
  const carets = EditorSelection.create(
    [2, 6, 12].map((at) => EditorSelection.cursor(at)),
  );
  const spec = moveByOneSpec(state.update({ selection: carets }).state, false);
  assert.ok(spec !== null);
  const after = state.update(spec).state;
  assert.equal(after.doc.toString(), 'two\n\none\n\nend');
  assert.deepEqual(
    after.selection.ranges.map(({ head }) => head),
    [1, 7, 12],
  );
});

await test('a move of a long section sends the short part beside it', () => {
  const long = `# Lo‸ng\n\n${'A line of text.\n\n'.repeat(500)}`;
  for (const [source, up] of [
    [`${long}# Short`, false],
    [`# Short\n\n${long}`, true],
  ] as const) {
    const state = stateOf(source);
    const spec = moveByOneSpec(state, up);
    assert.ok(spec !== null);
    const { changes } = state.update(spec);
    let sent = 0;
    changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
      sent += inserted.length;
    });
    assert.ok(sent < 20, String(sent));
  }
});

await test('a note over a Markdown limit keeps the line move', () => {
  const doc = 'a ==b== '.repeat(200);
  const marks = EditorState.create({
    doc,
    extensions: gatedMarkdown(noteMarkdown(), withinParseLimits(doc)),
  });
  assert.equal(markdownGrammarOn(marks), false);
  assert.equal(keepsLineMove(marks), true);
  assert.equal(keepsLineMove(stateOf('one‸\n\ntwo')), false);
});

await test('a move is an undo step of its own beside typed text', () => {
  const steps: string[] = [];
  const state = EditorState.create({
    extensions: documentHistory.of({
      canUndo: () => true,
      canRedo: () => false,
      undo: () => true,
      redo: () => false,
      closeStep: () => void steps.push('close'),
      watch: () => () => undefined,
    }),
  });
  asOwnStep(state, () => void steps.push('move'));
  assert.deepEqual(steps, ['close', 'move', 'close']);
});

await test('an indented block does not go into an item of a list', () => {
  assert.equal(moved('  pa‸ra\n\n- a\n- b', false), null);
  assert.equal(moved('- a\n- b\n\nend\n\n   pa‸ra', true), null);
  assert.equal(moved('  pa‸ra\n\n1. a', false), '1. a\n\n  pa‸ra');
  assert.equal(moved(' pa‸ra\n\n- a', false), '- a\n\n pa‸ra');
});

await test('an HTML block does not take in the block after a move', () => {
  assert.equal(moved('# H\n<br>‸', true), '<br>‸\n\n# H');
  assert.equal(moved('    co‸de\n\n<br>', false), '<br>\n\n    co‸de');
  assert.equal(moved('    co‸de\n<div>', false), '<div>\n\n    co‸de');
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
    const caret = stateOf(`${doc.slice(0, at)}‸${doc.slice(at)}`);
    const isRange = next(3) === 0;
    const state = isRange
      ? caret.update({ selection: { anchor: next(doc.length + 1), head: at } })
          .state
      : caret;
    // An item of a list and a row of a table have their own moves.
    if (
      keepsLineMove(state) ||
      inMovableListItem(state) ||
      tableContextAt(state, at).bodyRow
    )
      continue;
    const up = next(2) === 0;
    const spec = moveByOneSpec(state, up);
    assert.equal(canMoveBlock(state, up), spec !== null, JSON.stringify(doc));
    if (spec === null) continue;
    moves += 1;
    const after = state.update(editingTransaction(spec)).state;
    const label = JSON.stringify([doc, at, up, after.doc.toString()]);
    assert.deepEqual(lines(after.doc.toString()), lines(doc), label);
    if (isRange) continue;
    const line = after.doc.lineAt(after.selection.main.head);
    assert.equal(line.text, state.doc.lineAt(at).text, label);
  }
  assert.ok(moves > 300, String(moves));
});
