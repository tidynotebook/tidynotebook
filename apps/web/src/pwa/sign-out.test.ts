import assert from 'node:assert/strict';
import test from 'node:test';
import { clearAccount } from './sign-out.ts';

await test('an account that leaves the device takes its favourites with it', async (t) => {
  const waits = JSON.stringify({
    items: [],
    pending: [{ type: 'add', item: { kind: 'folder', path: 'Work' } }],
  });
  const kept = new Map([
    ['notesapp.favourites:a:one', waits],
    ['notesapp.favourites:b:one', waits],
  ]);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (original === undefined) Reflect.deleteProperty(globalThis, 'window');
    else Object.defineProperty(globalThis, 'window', original);
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        get length() {
          return kept.size;
        },
        key: (at: number) => [...kept.keys()][at] ?? null,
        getItem: (key: string) => kept.get(key) ?? null,
        removeItem: (key: string) => void kept.delete(key),
      },
    },
  });
  await clearAccount(null, 'a');
  assert.deepEqual([...kept.keys()], ['notesapp.favourites:b:one']);
});
