import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { leaveTableSpec } from './table-insert.ts';
import { typedCloserSpec } from './fence-close.ts';
import { continueBlockSpec } from './keymaps.ts';
import { noteMarkdownExtensions, parsedWhole } from './language.ts';
import { isTableDraft, tableDraft } from './table-draft.ts';
import { tableAt, tableGridEditing } from './table-grid.ts';
import { repeatedMarkerSpec, typedMarkers } from './typed-markers.ts';

// A busy machine can end the time budget of a parse. The clock stands still.
mock.method(Date, 'now', () => 0);

/** A parsed state from text that marks its caret with `‸`. */
function stateOf(source: string): EditorState {
  const caret = source.indexOf('‸');
  return parsedWhole(
    EditorState.create({
      doc: source.replace('‸', ''),
      selection: { anchor: caret },
      extensions: [
        noteMarkdownExtensions({ headless: true }),
        tableGridEditing(),
        typedMarkers(),
      ],
    }),
  );
}

function shown(state: EditorState): string {
  const { head } = state.selection.main;
  return `${state.doc.sliceString(0, head)}‸${state.doc.sliceString(head)}`;
}

function after(state: EditorState, spec: TransactionSpec | null): EditorState {
  assert.notEqual(spec, null, 'the command must apply');
  return parsedWhole(state.update(spec ?? {}).state);
}

/** Types text one character at a time, as a keyboard does. */
function typed(state: EditorState, text: string): EditorState {
  let next = state;
  for (const insert of text) {
    const { from, to } = next.selection.main;
    next = after(next, {
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      userEvent: 'input.type',
    });
  }
  return next;
}

await test('a table typed by hand keeps each character that a person types', () => {
  const source = '| Name | Size |\n| --- | ---: |\n| a.md | 12 |\n| b.md | 3 |';
  const state = typed(stateOf('‸'), source);
  assert.equal(shown(state), `${source}‸`);
  assert.equal(tableAt(state, 3), null);
});

await test('the grid takes a table over when the caret leaves it', () => {
  const source = '| a | b |\n| --- | --- |\n| 1 | 2 |';
  const state = typed(stateOf('‸'), `${source}\n\nText`);
  assert.equal(shown(state), `${source}\n\nText‸`);
  assert.equal(state.field(tableDraft), null);
  assert.notEqual(tableAt(state, 3), null);
});

await test('a cell of dashes in a table starts no draft', () => {
  for (const source of [
    '| a | b |\n| --- | --- |\n| ‸ | - |',
    '| a | b |\n| --- | --- |\n| 1 | 2 |\n| ‸ | - |',
  ]) {
    const state = typed(stateOf(source), '-');
    assert.equal(state.field(tableDraft), null);
    assert.equal(isTableDraft(state, 0, state.doc.length), false);
  }
});

await test('Enter on the empty last row leaves the table', () => {
  const table = '| a   |\n| --- |\n| 1   |';
  for (const [below, expected] of [
    ['', '\n\n‸'],
    ['\n', '\n\n‸'],
    ['\n\n', '\n\n‸'],
    ['\n\nText', '\n\n‸\n\nText'],
    ['\n\n\nText', '\n\n‸\nText'],
  ] as const) {
    const state = stateOf(`${table}\n| ‸    |${below}`);
    assert.equal(
      shown(after(state, leaveTableSpec(state))),
      `${table}${expected}`,
      JSON.stringify(below),
    );
  }
});

await test('Enter keeps a row with text and the only row of a table', () => {
  assert.equal(
    leaveTableSpec(stateOf('| a | b |\n| --- | --- |\n| ‸ | 2 |')),
    null,
  );
  const only = stateOf('| a   |\n| --- |\n| ‸    |');
  assert.equal(
    shown(after(only, leaveTableSpec(only))),
    '| a   |\n| --- |\n|     |\n\n‸',
  );
});

await test('Enter leaves a table in a quote and stays in the quote', () => {
  const state = stateOf('> | a   |\n> | --- |\n> | 1   |\n> | ‸    |');
  assert.equal(
    shown(after(state, leaveTableSpec(state))),
    '> | a   |\n> | --- |\n> | 1   |\n>\n> ‸',
  );
});

await test('a marker typed after the marker that Enter wrote goes', () => {
  for (const [source, mark, expected] of [
    ['- one‸', '-', '- one\n- ‸'],
    ['1. one‸', '2.', '1. one\n2. ‸'],
    ['- [ ] one‸', '-', '- [ ] one\n- [ ] ‸'],
    ['- [ ] one‸', '[ ]', '- [ ] one\n- [ ] ‸'],
    ['> one‸', '>', '> one\n> ‸'],
  ] as const) {
    const start = stateOf(source);
    const state = typed(after(start, continueBlockSpec(start)), mark);
    const spec = repeatedMarkerSpec(state, state.selection.main.head);
    assert.equal(shown(after(state, spec)), expected);
  }
});

await test('a marker on a line that a person started stays', () => {
  const nested = typed(stateOf('- ‸'), '-');
  assert.equal(repeatedMarkerSpec(nested, nested.selection.main.head), null);
  const start = stateOf('- one‸');
  const word = typed(after(start, continueBlockSpec(start)), 'a -');
  assert.equal(repeatedMarkerSpec(word, word.selection.main.head), null);
});

await test('a closing fence typed above the closer steps past it', () => {
  const state = stateOf('```js\ncode\n``‸\n```\n\nText');
  assert.equal(
    shown(after(state, typedCloserSpec(state, state.selection.main.head, '`'))),
    '```js\ncode\n```‸\n\nText',
  );
  const open = stateOf('```js\ncode\n``‸\ntext\n```');
  assert.equal(typedCloserSpec(open, open.selection.main.head, '`'), null);
  const first = stateOf('``‸\n```\ncode\n```');
  assert.equal(typedCloserSpec(first, first.selection.main.head, '`'), null);
});
