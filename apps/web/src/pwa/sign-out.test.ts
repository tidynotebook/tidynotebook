import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { signOutKeepingWork, signOutRemovingWork } from './sign-out.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  localStorage: page.localStorage,
  Event: page.Event,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const waits = JSON.stringify({
  items: [],
  pending: [{ type: 'add', item: { kind: 'folder', path: 'Work' } }],
});
const keys = () =>
  Object.keys(page.localStorage).filter((key) => key.includes(':'));

for (const [name, signOut, left] of [
  ['removes', () => signOutRemovingWork(null, 'a'), []],
  ['keeps', () => signOutKeepingWork(null), ['notesapp.favourites:a:one']],
] as const)
  await test(`a sign-out without a connection ${name} the work and closes the account`, async (t) => {
    t.mock.method(globalThis, 'fetch', () => Promise.reject(new TypeError()));
    page.localStorage.clear();
    page.localStorage.setItem('notesapp.favourites:a:one', waits);
    page.localStorage.setItem('notesapp.workspaces:a', '[{"name":"Secret"}]');
    page.localStorage.setItem('notesapp.cached-account', '{"accountId":"a"}');
    await signOut();
    assert.deepEqual(keys(), left);
    assert.equal(page.localStorage.getItem('notesapp.cached-account'), null);
    assert.equal(page.localStorage.getItem('notesapp.open-account'), 'ending');
  });
