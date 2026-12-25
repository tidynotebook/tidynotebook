import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import {
  closeAccount,
  onAccountClosed,
  watchOpenAccount,
} from './account-tabs.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  Event: page.Event,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const keptKey = 'notesapp.cached-account';

/** What a load of the session keeps when the server names an account. */
const signIn = (accountId: string) =>
  page.localStorage.setItem(keptKey, JSON.stringify({ accountId }));

/** The browser hears a change of another tab, or wakes this tab. */
const hear = (name: 'storage' | 'focus' | 'pageshow') =>
  page.dispatchEvent(new page.Event(name));

/** One tab with an account open, and how often it left the account. */
function openTab(t: TestContext, accountId: string, confirmed = true) {
  const tab = { left: 0 };
  const closed = new AbortController();
  t.after(() => closed.abort());
  watchOpenAccount(
    accountId,
    confirmed,
    () => {
      tab.left += 1;
    },
    closed.signal,
  );
  return tab;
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
  signIn('a');
  const tab = openTab(t, 'a');
  hear('storage');
  assert.equal(tab.left, 0);
});

await test('an account that the server did not name yet does not count as open', (t) => {
  page.localStorage.clear();
  signIn('b');
  const other = openTab(t, 'b');
  signIn('a');
  openTab(t, 'a', false);
  signIn('b');
  hear('storage');
  assert.equal(other.left, 0);
});

await test('the work of the account stops in the tab that signs out, before its data goes', (t) => {
  page.localStorage.clear();
  signIn('a');
  const app = openTab(t, 'a');
  let stopped = 0;
  const closed = new AbortController();
  t.after(() => closed.abort());
  onAccountClosed('a', () => (stopped += 1), closed.signal);
  closeAccount();
  assert.equal(stopped, 1);
  assert.equal(app.left, 0);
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
