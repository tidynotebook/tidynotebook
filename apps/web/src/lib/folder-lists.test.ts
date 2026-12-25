import assert from 'node:assert/strict';
import test from 'node:test';
import {
  forgetFolderLists,
  forgetIdleFolderLists,
  readFolderList,
} from './folder-lists.ts';

function browser(entries: Readonly<Record<string, string>>) {
  const kept = new Map(Object.entries(entries));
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

const old = {
  'notesapp.open-folders:one': '["Work"]',
  'notesapp.empty-folders:one': '["Ideas"]',
  'notesapp.empty-folders:two': '["Plans"]',
  'notesapp.theme': 'dark',
};

const ofTwoAccounts = {
  'notesapp.open-folders:a:one': '["Work"]',
  'notesapp.recent-folders:a:one': '["Work"]',
  'notesapp.empty-folders:a:one': '["Ideas"]',
  'notesapp.empty-folders:ab:one': '["Plans"]',
  'notesapp.theme': 'dark',
};

await test('the signed in account takes over every list of the older version', () => {
  const { kept, storage } = browser(old);
  assert.deepEqual(readFolderList('empty-folders', 'a', 'one', storage), [
    'Ideas',
  ]);
  assert.deepEqual(Object.fromEntries(kept), {
    'notesapp.theme': 'dark',
    'notesapp.open-folders:a:one': '["Work"]',
    'notesapp.empty-folders:a:one': '["Ideas"]',
    'notesapp.empty-folders:a:two': '["Plans"]',
  });
  assert.deepEqual(readFolderList('empty-folders', 'b', 'one', storage), []);
});

await test('a folder from a tab of the older version joins the list', () => {
  const { storage } = browser({
    'notesapp.empty-folders:a:one': '["Ideas"]',
    'notesapp.empty-folders:one': '["Ideas","New"]',
  });
  assert.deepEqual(readFolderList('empty-folders', 'a', 'one', storage), [
    'Ideas',
    'New',
  ]);
});

await test('a full storage loses no folder of the older version', () => {
  const { kept, storage } = browser(old);
  const full = {
    ...storage,
    length: kept.size,
    setItem: () => {
      throw new Error('full');
    },
  };
  assert.deepEqual(readFolderList('empty-folders', 'a', 'one', full), [
    'Ideas',
  ]);
  assert.deepEqual(Object.fromEntries(kept), old);
});

await test('a damaged list is no list', () => {
  const { storage } = browser({
    'notesapp.empty-folders:a:one': '{',
    'notesapp.empty-folders:a:two': '{"a":1}',
    'notesapp.empty-folders:a:three': '["Work",1]',
  });
  assert.deepEqual(readFolderList('empty-folders', 'a', 'one', storage), []);
  assert.deepEqual(readFolderList('empty-folders', 'a', 'two', storage), []);
  assert.deepEqual(readFolderList('empty-folders', 'a', 'three', storage), [
    'Work',
  ]);
});

await test('a sign-in keeps the lists of its account alone', () => {
  const { kept, storage } = browser({
    ...ofTwoAccounts,
    'notesapp.empty-folders:two': '["Later"]',
  });
  forgetIdleFolderLists('ab', storage);
  assert.deepEqual(Object.fromEntries(kept), {
    'notesapp.empty-folders:ab:one': '["Plans"]',
    'notesapp.empty-folders:ab:two': '["Later"]',
    'notesapp.theme': 'dark',
  });
});

await test('a sign-out keeps no list', () => {
  const { kept, storage } = browser({ ...ofTwoAccounts, ...old });
  forgetIdleFolderLists(null, storage);
  assert.deepEqual([...kept.keys()], ['notesapp.theme']);
});

await test('the removal of an account forgets its lists alone', () => {
  const { kept, storage } = browser(ofTwoAccounts);
  forgetFolderLists('a', storage);
  assert.deepEqual(
    [...kept.keys()],
    ['notesapp.empty-folders:ab:one', 'notesapp.theme'],
  );
});
