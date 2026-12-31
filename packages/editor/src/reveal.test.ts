import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EditorSelection,
  EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import {
  revealHold,
  revealSelection,
  setTouchInput,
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

await test('the drawing stands still during a drag', () => {
  let state = EditorState.create({ doc: 'one two', extensions: revealHold });
  const after = (spec: TransactionSpec) => {
    state = state.update(spec).state;
    const { from, to } = revealSelection(state);
    return [from, to];
  };
  const pointer = 'select.pointer';
  assert.deepEqual(
    after({ selection: { anchor: 1 }, userEvent: pointer }),
    [1, 1],
  );
  assert.deepEqual(
    after({ selection: { anchor: 1, head: 5 }, userEvent: pointer }),
    [1, 1],
  );
  assert.deepEqual(after({ changes: { from: 7, insert: '!' } }), [1, 5]);
  assert.deepEqual(
    after({ selection: EditorSelection.range(1, 6), userEvent: 'select' }),
    [1, 6],
  );
});

await test('the drawing stands still while a finger moves a handle', () => {
  const touched = EditorState.create({
    doc: 'one two',
    selection: { anchor: 1 },
    extensions: revealHold,
  }).update({ effects: setTouchInput.of(true) }).state;
  const handle = {
    selection: { anchor: 1, head: 5 },
    userEvent: 'select',
  };
  const held = revealSelection(touched.update(handle).state);
  assert.deepEqual([held.from, held.to], [1, 1]);
  const typed = touched.update({ effects: setTouchInput.of(false) }).state;
  const shown = revealSelection(typed.update(handle).state);
  assert.deepEqual([shown.from, shown.to], [1, 5]);
});
