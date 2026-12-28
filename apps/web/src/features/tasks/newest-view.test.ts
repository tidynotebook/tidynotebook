import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalStore, LocalChange } from '@tidynotebook/sync';
import {
  keepNewestView,
  newestView,
  taskViewKey,
  type TaskView,
} from './newest-view.ts';

const key = taskViewKey('ann', 'home');
const view = {
  key,
  tasks: [],
  completions: [],
  refused: 0,
  unapplied: new Map<string, Set<string>>(),
  source: 'synced',
} satisfies TaskView;

function openStore() {
  const listeners = new Set<(change: LocalChange) => void>();
  const store: Pick<LocalStore, 'subscribe'> = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const change = (kind: LocalChange['kind'], workspaceId = 'home') => {
    for (const listener of listeners)
      listener({ kind, accountId: 'ann', workspaceId, fileId: null });
  };
  return { store, listeners, change };
}

await test('the next screen starts with the newest tasks of its own workspace', () => {
  const { store, listeners } = openStore();
  assert.equal(newestView(store, key), undefined);
  keepNewestView(store, view);
  const next = { ...view, refused: 1 };
  keepNewestView(store, next);
  assert.equal(newestView(store, key), next);
  assert.equal(newestView(store, taskViewKey('ann', 'work')), undefined);
  assert.equal(listeners.size, 1);
});

await test('a reset of the workspace takes the tasks that the next screen starts with', () => {
  const { store, change } = openStore();
  keepNewestView(store, view);
  change('task');
  change('reset', 'work');
  assert.equal(newestView(store, key), view);
  change('reset');
  assert.equal(newestView(store, key), undefined);
  keepNewestView(store, view);
  assert.equal(newestView(store, key), view);
  change('reset');
  assert.equal(newestView(store, key), undefined);
});
