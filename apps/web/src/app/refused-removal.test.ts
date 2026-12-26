import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { readCachedAccount } from '../lib/cached-account.ts';
import {
  isWorkRemoved,
  leaveAccount,
  openAccount,
  sessionEnded,
} from './kept-account.ts';
import {
  forgetRefusedRemoval,
  noteRefusedRemoval,
  refusedRemoval,
} from './refused-removal.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  localStorage: page.localStorage,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

function signIn(accountId: string): void {
  sessionEnded();
  const account = readCachedAccount(
    JSON.stringify({ accountId, preferences: { appearance: 'system' } }),
  );
  assert.ok(account);
  openAccount(account);
}

await test('late work stays removed while the message shows and after it closes', () => {
  leaveAccount(true);
  noteRefusedRemoval('a');
  assert.equal(refusedRemoval(), 'a');
  assert.ok(isWorkRemoved('a'));
  forgetRefusedRemoval();
  assert.equal(refusedRemoval(), null);
  assert.ok(isWorkRemoved('a'));
});

await test('a sign-in ends the message, and a late refusal does not bring it back', () => {
  leaveAccount(true);
  noteRefusedRemoval('a');
  signIn('a');
  assert.equal(refusedRemoval(), null);
  noteRefusedRemoval('a');
  assert.equal(refusedRemoval(), null);
});

await test('the page keeps the message when the storage refuses the record', (t) => {
  signIn('a');
  leaveAccount(true);
  const setItem = t.mock.method(page.localStorage, 'setItem', () => {
    throw new Error('Full.');
  });
  noteRefusedRemoval('a');
  assert.equal(refusedRemoval(), 'a');
  forgetRefusedRemoval();
  assert.equal(refusedRemoval(), null);
  setItem.mock.restore();
});
