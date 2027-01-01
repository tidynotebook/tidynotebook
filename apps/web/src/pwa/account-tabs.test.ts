import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import type { Account } from '@tidynotebook/api-client';
import {
  isAccountLeft,
  openAccount,
  sessionEnded,
} from '../app/kept-account.ts';
import { readCachedAccount } from '../lib/cached-account.ts';
import { closeAccount, watchOpenAccount } from './account-tabs.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  Event: page.Event,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const { imageQueue } = await import('../features/editor/image-queue.ts');

const keptKey = 'notesapp.cached-account';

function accountOf(accountId: string): Account {
  const account = readCachedAccount(
    JSON.stringify({ accountId, preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  return account;
}

/** The server names an account. */
const signIn = (accountId: string) => openAccount(accountOf(accountId));

/** The browser hears a change of another tab, or wakes this tab. */
const hear = (name: 'storage' | 'focus' | 'pageshow') =>
  page.dispatchEvent(new page.Event(name));

/** One tab with an account open, and how often it left the account. */
function openTab(t: TestContext, accountId: string) {
  const tab = { left: 0 };
  const closed = new AbortController();
  t.after(() => closed.abort());
  watchOpenAccount(
    accountId,
    () => {
      tab.left += 1;
    },
    closed.signal,
  );
  return tab;
}

/** An image whose upload ends only when the queue stops it. */
function startImage(accountId: string) {
  const { promise: stopped, resolve } = Promise.withResolvers<void>();
  const note = { accountId, workspaceId: 'one', fileId: 'note', name: 'Plan' };
  imageQueue.add(
    {
      upload: (_note, _file, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            resolve();
            reject(signal.reason);
          });
        }),
      write: () => Promise.reject(new Error('Nothing went up.')),
    },
    note,
    [new File(['image'], 'photo.png')],
    { place: null, replaces: 0 },
  );
  return { stopped };
}

/** A storage that takes no new value. */
function fillStorage(t: TestContext) {
  const storage = page.localStorage;
  const full = {
    getItem: (key: string) => storage.getItem(key),
    removeItem: (key: string) => storage.removeItem(key),
    setItem: () => {
      throw new Error('quota');
    },
  };
  const swap = (value: unknown) =>
    Object.defineProperty(page, 'localStorage', { value, configurable: true });
  t.after(() => swap(storage));
  swap(full);
  return () => swap(storage);
}

for (const event of ['storage', 'focus', 'pageshow'] as const)
  await test(`a sign-out in another tab closes this one on ${event}`, (t) => {
    page.localStorage.clear();
    signIn('a');
    const tab = openTab(t, 'a');
    closeAccount();
    assert.equal(page.localStorage.getItem(keptKey), null);
    hear(event);
    hear(event);
    assert.equal(tab.left, 1);
  });

await test('a session that only ended keeps the tab', (t) => {
  page.localStorage.clear();
  signIn('a');
  const tab = openTab(t, 'a');
  page.localStorage.removeItem(keptKey);
  hear('storage');
  hear('focus');
  assert.equal(tab.left, 0);
});

await test('another account closes a tab that slept through its whole visit', (t) => {
  page.localStorage.clear();
  signIn('a');
  const sleeping = openTab(t, 'a');
  page.localStorage.removeItem(keptKey);
  signIn('b');
  openTab(t, 'b');
  page.localStorage.removeItem(keptKey);
  hear('pageshow');
  assert.equal(sleeping.left, 1);
});

await test('the same account can sign in again', (t) => {
  page.localStorage.clear();
  signIn('a');
  closeAccount();
  sessionEnded();
  signIn('a');
  const tab = openTab(t, 'a');
  hear('storage');
  assert.equal(tab.left, 0);
});

await test('an account that the server did not name yet does not count as open', (t) => {
  page.localStorage.clear();
  signIn('b');
  const other = openTab(t, 'b');
  page.localStorage.setItem(keptKey, JSON.stringify({ accountId: 'a' }));
  openTab(t, 'a');
  hear('storage');
  assert.equal(other.left, 0);
});

await test('the images of a tab stop when its account closes in another tab', async (t) => {
  page.localStorage.clear();
  signIn('a');
  openTab(t, 'a');
  const upload = startImage('a');
  page.localStorage.removeItem(keptKey);
  page.localStorage.setItem('notesapp.open-account', 'none');
  hear('storage');
  await upload.stopped;
  assert.equal(imageQueue.running(), false);
});

await test('a tab forgets the last pages of the account that left', (t) => {
  page.localStorage.clear();
  signIn('a');
  openTab(t, 'a');
  page.sessionStorage.setItem('notesapp.last-route.one', '/w/one');
  page.sessionStorage.setItem('notesapp:open-address', '/w/one');
  page.localStorage.removeItem(keptKey);
  page.localStorage.setItem('notesapp.open-account', 'none');
  hear('storage');
  assert.equal(page.sessionStorage.getItem('notesapp.last-route.one'), null);
  assert.equal(page.sessionStorage.getItem('notesapp:open-address'), '/w/one');
});

await test('a sign-in that a full storage refused stays open until a sign-out', (t) => {
  page.localStorage.clear();
  sessionEnded();
  const makeSpace = fillStorage(t);
  signIn('a');
  assert.equal(page.localStorage.getItem('notesapp.open-account'), 'none');
  assert.equal(isAccountLeft('a'), false);
  const tab = openTab(t, 'a');
  hear('storage');
  hear('focus');
  assert.equal(tab.left, 0);
  makeSpace();
  closeAccount();
  hear('storage');
  assert.equal(tab.left, 1);
});
