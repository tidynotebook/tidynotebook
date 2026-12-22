import assert from 'node:assert/strict';
import test from 'node:test';
import {
  initialTreeState,
  treeStateReducer,
  treeTabStop,
  type TreeEvent,
} from './tree-state.ts';

const order = ['a', 'b', 'c', 'd'];
const anchor = { top: 0, left: 0, width: 0, height: 0 };
const after = (...events: readonly TreeEvent[]) =>
  events.reduce(treeStateReducer, initialTreeState);
const openMenu = (key: string): TreeEvent => ({
  kind: 'openMenu',
  key,
  order,
  anchor,
  keyboard: false,
});

await test('a menu inside the selection acts on every row of it', () => {
  const state = after(
    { kind: 'toggle', key: 'c' },
    { kind: 'toggle', key: 'a' },
    openMenu('c'),
  );
  assert.deepEqual(state.menu?.keys, ['a', 'c']);
  assert.equal(state.selection.keys.size, 2);
  assert.equal(state.menu?.returnKey, 'c');
});

await test('a menu outside the selection acts on its row and clears the rest', () => {
  const state = after({ kind: 'toggle', key: 'a' }, openMenu('d'));
  assert.deepEqual(state.menu?.keys, ['d']);
  assert.equal(state.selection.keys.size, 0);
  assert.equal(state.focusKey, 'd');
});

await test('the first pick takes the open note along', () => {
  const state = after({ kind: 'toggle', key: 'c', current: 'a' });
  assert.deepEqual([...state.selection.keys], ['a', 'c']);
  assert.equal(state.focusKey, 'c');
});

await test('a range starts at the place of the keys', () => {
  const state = after({ kind: 'range', key: 'c', from: 'b', order });
  assert.deepEqual([...state.selection.keys], ['b', 'c']);
});

await test('an event that changes nothing keeps the state', () => {
  const state = after({ kind: 'focus', key: 'a' });
  for (const event of [
    { kind: 'focus', key: 'a' },
    { kind: 'rows', order },
    { kind: 'clear' },
    { kind: 'message', message: null },
  ] as const)
    assert.equal(treeStateReducer(state, event), state, event.kind);
});

await test('the tab order holds one row that the window shows', () => {
  assert.equal(treeTabStop(['a', 'b'], 'b', 'a'), 'b');
  assert.equal(treeTabStop(['b', 'a'], 'z', 'a'), 'a');
  assert.equal(treeTabStop(['b', 'a'], 'z', null), 'b');
  assert.equal(treeTabStop([], null, null), null);
});
