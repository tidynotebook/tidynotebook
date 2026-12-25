import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { defaultDatabaseName } from './database.ts';
import { canHoldNotes } from './kept-database.ts';

function useStorage(t: TestContext, get: () => unknown): void {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get });
  t.after(() => {
    if (before === undefined) Reflect.deleteProperty(globalThis, 'indexedDB');
    else Object.defineProperty(globalThis, 'indexedDB', before);
  });
}

const refuses = (name: string) => ({
  databases: () => Promise.reject(new DOMException('No.', name)),
});

for (const [name, storage, answer] of [
  ['no storage', () => undefined, false],
  ['an empty storage', () => new IDBFactory(), false],
  [
    'a storage that it refuses to this site',
    () => refuses('SecurityError'),
    false,
  ],
  ['a storage that fails', () => refuses('UnknownError'), true],
  ['a storage that cannot list its databases', () => ({}), true],
] as const)
  await test(`a browser with ${name} ${answer ? 'can hold' : 'holds no'} notes`, async (t) => {
    useStorage(t, storage);
    assert.equal(await canHoldNotes(), answer);
  });

await test('a browser with the database of the app can hold notes', async (t) => {
  const storage = new IDBFactory();
  await new Promise((resolve, reject) => {
    const request = storage.open(defaultDatabaseName);
    request.onsuccess = () => {
      request.result.close();
      resolve(null);
    };
    request.onerror = reject;
  });
  useStorage(t, () => storage);
  assert.equal(await canHoldNotes(), true);
});
