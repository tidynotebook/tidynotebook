import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { history, undo } from '@codemirror/commands';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { leaveTableSpec } from './table-insert.ts';
import { typedCloserSpec } from './fence-close.ts';
import { continueBlockSpec } from './keymaps.ts';
import { orderedListNumbering } from './list-numbering.ts';
import { noteMarkdownExtensions, parsedWhole } from './language.ts';
import { isTableDraft, tableDraft } from './table-draft.ts';
import { tableAt, tableGridEditing } from './table-grid.ts';
import { repeatedMarker, typedMarkers } from './typed-markers.ts';

// A busy machine can end the time budget of a parse. The clock stands still.
mock.method(Date, 'now', () => 1_000_000);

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
        orderedListNumbering(),
        history(),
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

/** Types a line as the keyboard does, with the rule of the repeated marks. */
function keyed(state: EditorState, text: string): EditorState {
  let next = state;
  for (const key of text) {
    const repeated =
      key === ' ' ? repeatedMarker(next, next.selection.main.head) : null;
    next =
      repeated === null
        ? typed(next, key)
        : after(after(next, repeated.space), repeated.removal);
  }
  return next;
}

function entered(source: string): EditorState {
  const state = stateOf(source);
  return after(state, continueBlockSpec(state));
}

function undone(state: EditorState): EditorState {
  let next = state;
  undo({ state, dispatch: (transaction) => (next = transaction.state) });
  return parsedWhole(next);
}

await test('a mark that repeats the mark of Enter goes one time', () => {
  for (const [source, text, expected] of [
    ['- one‸', '- two', '- two'],
    ['- one‸', '- - -', '- - -'],
    ['- one‸', '- - two', '- - two'],
    ['* one‸', '* two', '* two'],
    ['1. one‸', '2. two', '2. two'],
    ['- [ ] one‸', '- two', '- [ ] two'],
    ['- [ ] one‸', '[ ] two', '- [ ] two'],
    ['- [ ] one‸', '- [ ] two', '- [ ] two'],
    ['- [ ] one‸', '- - two', '- [ ] - two'],
    ['> one‸', '> two', '> two'],
    ['> one‸', '> > nested', '> > nested'],
    ['> > one‸', '> > two', '> > two'],
    ['> - one‸', '- two', '> - two'],
  ] as const) {
    const first = source.replace('‸', '');
    assert.equal(
      shown(keyed(entered(source), text)),
      `${first}\n${expected}‸`,
      text,
    );
  }
});

await test('the state of a typed task box wins', () => {
  for (const text of ['- [x] done', '[x] done'])
    assert.equal(
      shown(keyed(entered('- [ ] one‸'), text)),
      '- [ ] one\n- [x] done‸',
    );
});

await test('text that is no exact repeat stays as a person types it', () => {
  for (const [source, written, text] of [
    ['- one‸', '- ', '* two'],
    ['- one‸', '- ', 'a - two'],
    ['1. one‸', '2. ', '2024. was good'],
    ['1. one‸', '2. ', '3. 5. 7. are primes'],
    ['1. one‸', '2. ', '2) two'],
    ['> > one‸', '> > ', '> two'],
  ] as const) {
    const start = entered(source);
    const end = start.selection.main.head;
    const state = keyed(start, text);
    assert.equal(state.doc.sliceString(end - written.length, end), written);
    // The numbering of a nested list can change its number, as it always did.
    assert.equal(state.doc.length, end + text.length, text);
    assert.equal(repeatedMarker(state, state.doc.length), null);
  }
  const own = typed(stateOf('- ‸'), '-');
  assert.equal(repeatedMarker(own, own.selection.main.head), null);
});

await test('another edit or a caret that moves ends the rule', () => {
  for (const source of ['- milk ‸', '> milk ‸']) {
    const mark = source.slice(0, 2);
    let state = entered(source);
    for (let count = 0; count < 3; count += 1) {
      const { head } = state.selection.main;
      state = after(state, {
        changes: { from: head - 1, to: head },
        userEvent: 'delete.backward',
      });
    }
    assert.equal(
      shown(keyed(state, `${mark}2 litres`)),
      `${mark}milk ${mark}2 litres‸`,
    );
  }
  const undoneEnter = undone(entered('- milk ‸'));
  assert.equal(shown(keyed(undoneEnter, '- 2')), '- milk - 2‸');
  const start = entered('- one‸');
  const { head } = start.selection.main;
  const moved = after(after(start, { selection: { anchor: 0 } }), {
    selection: { anchor: head },
  });
  assert.equal(shown(keyed(moved, '- two')), '- one\n- - two‸');
});

await test('one undo gives back the mark that a person typed', () => {
  for (const [source, text, expected] of [
    ['- one‸', '- ', '- one\n- - ‸'],
    ['1. one‸', '2. ', '1. one\n2. 2. ‸'],
    ['> one‸', '> ', '> one\n> > ‸'],
    ['- [ ] one‸', '[x] ', '- [ ] one\n- [ ] [x] ‸'],
  ] as const) {
    const back = undone(keyed(entered(source), text));
    assert.equal(shown(back), expected);
    assert.equal(shown(keyed(back, 'two')), expected.replace('‸', 'two‸'));
  }
});

await test('Enter on an empty nested item writes a mark that can repeat', () => {
  assert.equal(
    shown(keyed(entered('- one\n  - ‸'), '- two')),
    '- one\n- two‸',
  );
});

await test('a draft stays while a person selects or undoes in it', () => {
  const start = typed(stateOf('‸'), '| a | b |\n| --- | ---');
  const { head } = start.selection.main;
  const selected = after(start, {
    selection: { anchor: head - 3, head },
    userEvent: 'select',
  });
  assert.notEqual(selected.field(tableDraft), null);
  assert.equal(shown(typed(selected, ':-- |')), '| a | b |\n| --- | :-- |‸');
  const back = undone(typed(selected, ':--'));
  assert.notEqual(back.field(tableDraft), null);
  assert.equal(back.doc.toString(), '| a | b |\n| --- | ---');
});

await test('an undo or a redo that writes the table again starts a draft', () => {
  const start = typed(stateOf('Text‸'), '\n\n| a | b |\n| --- | --');
  const { head } = start.selection.main;
  const removed = after(start, {
    changes: { from: 4, to: head },
    userEvent: 'cut',
  });
  assert.equal(removed.field(tableDraft), null);
  const again = undone(removed);
  assert.equal(again.field(tableDraft), 6);
  assert.equal(shown(typed(again, '- |')).endsWith('| --- | --- |‸'), true);
});

await test('a line written directly above the header keeps the draft', () => {
  const start = typed(stateOf('Text\n\n‸'), '| a | b |\n| --- | --');
  const { head } = start.selection.main;
  for (const insert of ['Remote\n', 'Remote\n\n']) {
    const state = after(start, { changes: { from: 6, insert } });
    assert.equal(state.field(tableDraft), 6 + insert.length);
    assert.equal(state.selection.main.head, head + insert.length);
  }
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
