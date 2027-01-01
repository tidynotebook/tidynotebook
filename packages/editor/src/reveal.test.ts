import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EditorSelection,
  EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import { YSyncConfig, ySyncAnnotation } from 'y-codemirror.next';
import {
  openDocumentSession,
  startDocument,
} from '@tidynotebook/note-document';
import { editorBinding } from '@tidynotebook/note-document/editor-bridge';
import {
  revealHold,
  revealSelection,
  setTouchInput,
  showsMarks,
  showsSource,
} from './reveal.ts';

await test('a caret in a construct or at its edge shows the source', () => {
  for (const at of [2, 4, 6])
    assert.equal(showsSource({ from: at, to: at }, 2, 6), true);
  for (const at of [1, 7])
    assert.equal(showsSource({ from: at, to: at }, 2, 6), false);
});

await test('a range shows the source only when it ends inside', () => {
  for (const [from, to] of [
    [0, 3],
    [3, 9],
    [3, 5],
    [2, 5],
    [3, 6],
  ] as const)
    assert.equal(showsSource({ from, to }, 2, 6), true, `${from} to ${to}`);
  for (const [from, to] of [
    [0, 9],
    [2, 6],
    [0, 2],
    [6, 9],
  ] as const)
    assert.equal(showsSource({ from, to }, 2, 6), false, `${from} to ${to}`);
});

await test('a range opens no inline construct, and closes none', () => {
  // The marks of `**bold**` at 2 to 10.
  const element = { from: 2, to: 10 };
  const marks = [
    { from: 2, to: 4 },
    { from: 8, to: 10 },
  ];
  const shows = (from: number, to: number, caret: number | null = null) =>
    showsMarks({ from, to, caret }, element, marks);
  for (const at of [2, 6, 10]) assert.equal(shows(at, at), true);
  for (const [from, to] of [
    [4, 8],
    [0, 6],
    [6, 12],
    [2, 10],
    [0, 20],
  ] as const) {
    assert.equal(shows(from, to), false, `${from} to ${to}`);
    assert.equal(shows(from, to, 0), false, `${from} to ${to}`);
    assert.equal(shows(from, to, 6), true, `${from} to ${to}`);
  }
  // A search or a command can select a part of the hidden marks.
  for (const [from, to] of [
    [3, 6],
    [8, 10],
    [0, 9],
  ] as const)
    assert.equal(shows(from, to), true, `${from} to ${to}`);
});

const drawn = (state: EditorState) => {
  const { from, to, caret } = revealSelection(state);
  return from === to ? [from] : [from, to, caret];
};

await test('the drawing stands still while a pointer selects', () => {
  let state = EditorState.create({ doc: 'one two', extensions: revealHold });
  const after = (spec: TransactionSpec) => {
    state = state.update(spec).state;
    return drawn(state);
  };
  const userEvent = 'select.pointer';
  assert.deepEqual(after({ selection: { anchor: 1 }, userEvent }), [0]);
  const range = { anchor: 1, head: 5 };
  assert.deepEqual(after({ selection: range, userEvent }), [0]);
  assert.deepEqual(
    after({ selection: EditorSelection.range(1, 6), userEvent: 'select' }),
    [1, 6, 0],
  );
  assert.deepEqual(after({ changes: { from: 7, insert: '!' } }), [1, 6, null]);
  assert.deepEqual(after({ selection: { anchor: 2 } }), [2]);
  assert.deepEqual(after({ selection: { anchor: 2, head: 4 } }), [2, 4, 2]);
});

const session = openDocumentSession(startDocument('one two'));
test.after(() => session.destroy());
const { awareness, text } = editorBinding(session);
const fromDocument = ySyncAnnotation.of(new YSyncConfig(text, awareness));

await test('a change of another person keeps the open construct', () => {
  const state = EditorState.create({
    doc: 'one two',
    selection: { anchor: 5 },
    extensions: revealHold,
  }).update({ selection: { anchor: 5, head: 7 } }).state;
  const remote = state.update({
    changes: { from: 0, insert: 'new ' },
    annotations: fromDocument,
  }).state;
  assert.deepEqual(drawn(remote), [9, 11, 9]);
});

await test('a change of another person ends no drag', () => {
  const pressed = EditorState.create({
    doc: 'one two',
    selection: { anchor: 5 },
    extensions: revealHold,
  }).update({
    selection: { anchor: 1, head: 3 },
    userEvent: 'select.pointer',
  }).state;
  const remote = pressed.update({
    changes: { from: 0, insert: 'new ' },
    annotations: fromDocument,
  }).state;
  assert.deepEqual(drawn(remote), [9]);
});

await test('the drawing stands still while a finger moves a handle', () => {
  const touched = EditorState.create({
    doc: 'one two',
    selection: { anchor: 1 },
    extensions: revealHold,
  }).update({ effects: setTouchInput.of(true) }).state;
  const handle = { selection: { anchor: 1, head: 5 }, userEvent: 'select' };
  assert.deepEqual(drawn(touched.update(handle).state), [1]);
  const typed = touched.update({ effects: setTouchInput.of(false) }).state;
  assert.deepEqual(drawn(typed.update(handle).state), [1, 5, 1]);
});
