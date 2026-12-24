import assert from 'node:assert/strict';
import test from 'node:test';
import { taskRowKeyIntent, type TaskRowKey } from './task-row-keys.ts';

const press = (key: string, held: Partial<TaskRowKey> = {}) =>
  taskRowKeyIntent({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    ...held,
  });

await test('each key of a task row has its action', () => {
  assert.equal(press('ArrowDown'), 'next');
  assert.equal(press('ArrowUp'), 'previous');
  assert.equal(press(' '), 'complete');
  assert.equal(press('Enter'), 'open');
  assert.equal(press('F2'), 'edit');
  assert.equal(press('t'), 'reschedule');
  assert.equal(press('T'), 'reschedule');
  assert.equal(press('Delete'), 'trash');
  assert.equal(press('Backspace', { metaKey: true }), 'trash');
  assert.deepEqual(press('1'), { priority: 1 });
  assert.deepEqual(press('4'), { priority: 4 });
});

await test('a row leaves the keys of the browser and of the page alone', () => {
  assert.equal(press('Backspace'), null);
  assert.equal(press('5'), null);
  assert.equal(press('y'), null);
  assert.equal(press('1', { metaKey: true }), null);
  assert.equal(press('t', { ctrlKey: true }), null);
  assert.equal(press('t', { altKey: true }), null);
});

await test('a held key moves through the rows and changes none of them', () => {
  assert.equal(press('ArrowDown', { repeat: true }), 'next');
  for (const key of ['Delete', ' ', 't', '1', 'Enter'])
    assert.equal(press(key, { repeat: true }), null);
});

await test('the keys of the sidebar tree pick many rows', () => {
  assert.deepEqual(press('x'), { pick: 'toggle' });
  assert.deepEqual(press('ArrowDown', { shiftKey: true }), { pick: 'next' });
  assert.deepEqual(press('ArrowUp', { shiftKey: true, repeat: true }), {
    pick: 'previous',
  });
  assert.deepEqual(press('a', { ctrlKey: true }), { pick: 'all' });
  assert.deepEqual(press('a', { metaKey: true }), { pick: 'all' });
  assert.deepEqual(press('Escape'), { pick: 'clear' });
  assert.equal(press('a'), null);
  assert.equal(press('x', { repeat: true }), null);
  assert.equal(press('x', { ctrlKey: true }), null);
});
