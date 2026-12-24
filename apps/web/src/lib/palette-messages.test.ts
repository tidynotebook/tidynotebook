import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptyMessage,
  listMessage,
  taskStateOf,
  type ListFacts,
} from './palette-messages.ts';

const good: ListFacts = {
  openFilter: null,
  onDevice: true,
  device: 'ready',
  more: false,
};

await test('a device that holds every note says nothing', () => {
  assert.equal(listMessage(good), '');
  assert.equal(listMessage({ ...good, more: true }), '');
});

await test('a device that failed or lacks a note says so when it alone answers', () => {
  assert.match(listMessage({ ...good, device: 'failed' }), /could not search/);
  assert.match(
    listMessage({ ...good, device: 'partial' }),
    /not on this device/,
  );
  for (const device of ['failed', 'partial'] as const)
    assert.equal(listMessage({ ...good, onDevice: false, device }), '');
});

await test('a full answer of the server can hide notes that the device lacks', () => {
  const facts = { ...good, onDevice: false, more: true } as const;
  assert.match(listMessage({ ...facts, device: 'partial' }), /can be more/);
  assert.match(listMessage({ ...facts, device: 'failed' }), /can be more/);
});

await test('a filter that does not count comes first', () => {
  const openFilter = 'Type is:todo or is:done.';
  assert.equal(
    listMessage({ ...good, openFilter, device: 'failed' }),
    openFilter,
  );
});

await test('an empty list never says that no note matches when that is not known', () => {
  const list = { typed: true, rows: [], filterHint: 'No notes match.' };
  assert.equal(emptyMessage({ ...list, message: '' }), 'No notes match.');
  assert.equal(emptyMessage({ ...list, message: 'Some notes' }), '');
  const rows = [{ kind: 'action' }];
  assert.equal(
    emptyMessage({ ...list, rows, message: '' }),
    'No notes or tasks match.',
  );
});

await test('storage that could not open ends the wait for the tasks', () => {
  const tasks = { role: 'owner', loading: true, failed: false };
  assert.equal(taskStateOf(tasks, false), 'loading');
  assert.equal(taskStateOf(tasks, true), 'failed');
  assert.equal(taskStateOf({ ...tasks, loading: false }, false), 'ready');
  assert.equal(taskStateOf({ ...tasks, role: undefined }, true), 'ready');
});
