import assert from 'node:assert/strict';
import test from 'node:test';
import { clearAccount, signOutKeepingWork } from './sign-out.ts';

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

await test('a sign-out that keeps the work ends the uploads after the session', async () => {
  const steps: string[] = [];
  const step = (name: string) => () => {
    steps.push(name);
    return Promise.resolve();
  };
  await signOutKeepingWork(null, step('session'), step('images'));
  assert.deepEqual(steps, ['session', 'images']);
  const refused = signOutKeepingWork(
    null,
    () => Promise.reject(new Error('offline')),
    step('images'),
  );
  await assert.rejects(refused);
  assert.equal(steps.length, 2);
});
