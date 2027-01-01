import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetAccountRecords, forgetIdleRecords } from './account-records.ts';
import { accountRecords, unsentDisplayKey } from './browser-records.ts';

/** A local storage of the browser with these records. */
function browser(records: Readonly<Record<string, string>>) {
  const kept = new Map(Object.entries(records));
  return {
    kept,
    storage: {
      get length() {
        return kept.size;
      },
      key: (at: number) => [...kept.keys()][at] ?? null,
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
  };
}

const waiting = JSON.stringify({
  items: [],
  pending: [{ type: 'add', item: { kind: 'folder', path: 'Work' } }],
});
const sent = JSON.stringify({ items: [], pending: [] });

/** Every record that one account can have in two workspaces. */
const recordsOf = (account: string, favourites = waiting) => ({
  ...Object.fromEntries(
    accountRecords.map((name) => [`notesapp.${name}:${account}:one`, 'x']),
  ),
  [`notesapp.favourites:${account}:one`]: favourites,
  [`notesapp.favourites:${account}:two`]: sent,
  [`notesapp.workspaces:${account}`]: '[]',
  [`notesapp.workspace:${account}`]: 'one',
  [`notesapp.plan-storage.${account}`]: 'closed',
  [`notesapp.setup-hint.mail.${account}`]: 'dismissed',
});
/** The choices of an account, which hold only identifiers. */
const choicesOf = (account: string) => ({
  [`notesapp.first-note-dismissed:${account}:one`]: 'x',
  [`notesapp.plan-storage:${account}:one`]: 'x',
  [`notesapp.second-day-notes:${account}:one`]: 'x',
  [`notesapp.setup-hint:${account}:one`]: 'x',
  [`notesapp.workspace:${account}:one`]: 'x',
  [`notesapp.workspace:${account}`]: 'one',
  [`notesapp.plan-storage.${account}`]: 'closed',
  [`notesapp.setup-hint.mail.${account}`]: 'dismissed',
});
const unsentOf = (account: string) => ({
  [`notesapp.app-access:${account}:one`]: 'x',
  [`notesapp.folder-moves:${account}:one`]: 'x',
  [`notesapp.note-words:${account}:one`]: 'x',
  [`notesapp.returned-kept:${account}:one`]: 'x',
  [`notesapp.returned-notes:${account}:one`]: 'x',
  [`notesapp.returned-tasks:${account}:one`]: 'x',
  [`notesapp.returned-words:${account}:one`]: 'x',
  [`notesapp.task-words:${account}:one`]: 'x',
});
const device = {
  'notesapp.theme': 'dark',
  'notesapp.theme-family': 'nord',
  'notesapp.sidebar': '300',
};
const look = {
  'notesapp.cached-account': '{}',
  'notesapp.slash-recent': 'table',
  'notesapp.theme-imported': '{"name":"Harbour"}',
};

await test('the removal of an account leaves nothing of it, and all of the others', () => {
  const { kept, storage } = browser({
    ...device,
    ...look,
    'notesapp.theme-family': 'custom-harbour',
    ...recordsOf('a'),
    ...recordsOf('ab'),
    [unsentDisplayKey]: '{"a":{"textSize":18},"ab":{"textSize":20}}',
  });
  forgetAccountRecords('a', storage);
  assert.deepEqual(Object.fromEntries(kept), {
    'notesapp.theme': 'dark',
    'notesapp.sidebar': '300',
    ...recordsOf('ab'),
    [unsentDisplayKey]: '{"ab":{"textSize":20}}',
  });
  forgetAccountRecords('ab', storage);
  assert.deepEqual([...kept.keys()], ['notesapp.theme', 'notesapp.sidebar']);
});

await test('a sign-out that keeps the work leaves what waits and the choices of the person', () => {
  const { kept, storage } = browser({
    ...device,
    ...look,
    ...recordsOf('a'),
    [unsentDisplayKey]: '{"a":{"textSize":18}}',
  });
  forgetIdleRecords(null, storage);
  assert.deepEqual(Object.fromEntries(kept), {
    ...device,
    ...choicesOf('a'),
    'notesapp.favourites:a:one': waiting,
    ...unsentOf('a'),
    [unsentDisplayKey]: '{"a":{"textSize":18}}',
  });
});

await test('a sign-in keeps its own records, and the folders of an older version', () => {
  const { kept, storage } = browser({
    ...device,
    ...look,
    ...recordsOf('a', sent),
    ...recordsOf('b', sent),
    'notesapp.empty-folders:three': '["Later"]',
  });
  forgetIdleRecords('b', storage);
  assert.deepEqual(Object.fromEntries(kept), {
    ...device,
    ...look,
    ...recordsOf('b', sent),
    ...choicesOf('a'),
    ...unsentOf('a'),
    'notesapp.empty-folders:b:three': '["Later"]',
  });
});
