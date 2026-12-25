import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Window } from 'happy-dom';
import { leaveAccount, sessionEnded } from '../app/kept-account.ts';
import { syncTabKey } from '../pwa/sync-tab.ts';
import { forgetAccountRecords, forgetIdleRecords } from './account-records.ts';
import { createTaskWords, findClosedTabs, hasTaskWords } from './task-words.ts';

const page = new Window({ url: 'https://notes.example/' });
for (const [name, value] of Object.entries({
  window: page,
  localStorage: page.localStorage,
  sessionStorage: page.sessionStorage,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

let openTabs: readonly string[] = [];
Object.defineProperty(navigator, 'locks', {
  configurable: true,
  value: {
    query: async () => ({
      held: openTabs.map((tab) => ({ name: `notesapp-sync-tab:${tab}` })),
    }),
  },
});

const signIn = (accountId: string) =>
  page.localStorage.setItem(
    'notesapp.cached-account',
    JSON.stringify({ accountId }),
  );
/** Goes on as the page of another tab. */
async function inTab(tab: string) {
  openTabs = [...new Set([...openTabs, tab])];
  page.sessionStorage.setItem(syncTabKey, tab);
  await findClosedTabs();
}
async function closeTab(tab: string) {
  openTabs = openTabs.filter((open) => open !== tab);
  await findClosedTabs();
}
const readText = (value: unknown) => (typeof value === 'string' ? value : null);
const field = (slot = 'new') => createTaskWords('me', slot, readText);
const textOf = (found: { readonly value: string } | null) => found?.value;

beforeEach(async () => {
  page.localStorage.clear();
  openTabs = [];
  signIn('me');
  await inTab('one');
});

await test('words come back after a reload of the same tab', () => {
  field().write('a', 'Buy milk');
  assert.equal(textOf(field().find(['a'])), 'Buy milk');
  assert.equal(field().find(['b']), null);
  assert.equal(field('edit:1').find(['a']), null);
});

await test('another open tab does not show or remove the words', async () => {
  field().write('a', 'Buy milk');
  await inTab('two');
  const other = field();
  assert.equal(other.find(['a']), null);
  other.write('a', 'Call Bob');
  other.end();
  await inTab('one');
  assert.equal(textOf(field().find(['a'])), 'Buy milk');
});

await test('a new tab takes over the words of a closed one', async () => {
  field().write('a', 'Buy milk');
  await inTab('two');
  await closeTab('one');
  const next = field();
  assert.equal(textOf(next.find(['a'])), 'Buy milk');
  next.write('a', 'Buy milk and tea');
  assert.deepEqual(field().takeAll(['a']), ['Buy milk and tea']);
});

await test('the taken words stay until the next write, and end removes them', () => {
  field().write('a', 'Buy milk');
  const next = field();
  next.find(['a']);
  assert.equal(textOf(field().find(['a'])), 'Buy milk');
  next.end();
  assert.equal(field().find(['a']), null);
  next.write('a', 'Late');
  assert.equal(field().find(['a']), null);
});

await test('a full device keeps the older words', (t) => {
  field().write('a', 'Buy milk');
  const next = field();
  next.find(['a']);
  const setItem = t.mock.method(window.localStorage, 'setItem', () => {
    throw new Error('Full');
  });
  next.write('a', 'Buy milk and tea');
  assert.equal(setItem.mock.callCount(), 1);
  assert.equal(textOf(field().find(['a'])), 'Buy milk');
});

await test('a sign-out can remove the words, and no open field writes them again', () => {
  const open = field();
  open.write('a', 'Buy milk');
  assert.equal(hasTaskWords('me'), true);
  leaveAccount();
  forgetAccountRecords('me', window.localStorage);
  assert.equal(hasTaskWords('me'), false);
  open.write('a', 'Buy milk and tea');
  assert.equal(hasTaskWords('me'), false);
});

await test('a sign-out can keep the words for the next sign-in of the account', () => {
  const open = field();
  open.write('a', 'Buy milk');
  leaveAccount();
  forgetIdleRecords(null, window.localStorage);
  forgetIdleRecords('mia', window.localStorage);
  assert.equal(hasTaskWords('me'), true);
  assert.equal(hasTaskWords('mia'), false);
  sessionEnded();
  signIn('me');
  assert.equal(textOf(field().find(['a'])), 'Buy milk');
});

await test('two tabs do not take the words of one closed tab', async () => {
  field().write('a', 'Buy milk');
  await inTab('two');
  await inTab('three');
  await closeTab('one');
  assert.equal(textOf(field().find(['a'])), 'Buy milk');
  page.sessionStorage.setItem(syncTabKey, 'two');
  assert.equal(field().find(['a']), null);
});
