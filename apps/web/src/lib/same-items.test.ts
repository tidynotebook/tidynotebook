import assert from 'node:assert/strict';
import test from 'node:test';
import { areSameItems } from './same-items.ts';
import { showsSameInTree, type NoteSummary } from './note-list.ts';

const note: NoteSummary = {
  fileId: 'a',
  path: 'Work/a.md',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  localOnly: false,
  unsent: false,
};

await test('a list is the same only with the same items in the same order', () => {
  const same = (one: string, other: string) => one === other;
  assert.ok(areSameItems(['a', 'b'], ['a', 'b'], same));
  assert.equal(areSameItems(['a', 'b'], ['b', 'a'], same), false);
  assert.equal(areSameItems(['a', 'b'], ['a'], same), false);
  assert.equal(areSameItems(['a'], ['a', 'b'], same), false);
});

await test('a new time changes the tree only when the time orders it', () => {
  const time = '2026-02-01T00:00:00Z';
  const saved = { ...note, updatedAt: time };
  assert.ok(showsSameInTree('name-ascending')(note, saved));
  assert.ok(showsSameInTree('created-descending')(note, saved));
  assert.equal(showsSameInTree('updated-descending')(note, saved), false);
  const made = { ...note, createdAt: time };
  assert.ok(showsSameInTree('name-ascending')(note, made));
  assert.ok(showsSameInTree('updated-descending')(note, made));
  assert.equal(showsSameInTree('created-descending')(note, made), false);
  for (const change of [
    { path: 'Work/b.md' },
    { unsent: true },
    { localOnly: true },
  ])
    assert.equal(
      showsSameInTree('name-ascending')(note, { ...note, ...change }),
      false,
    );
});
