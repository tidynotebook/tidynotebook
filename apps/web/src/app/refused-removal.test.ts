import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { readCachedAccount } from '../lib/cached-account.ts';
import {
  isWorkRemoved,
  leaveAccount,
  openAccount,
  rememberAccount,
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

for (const isStorageFull of [false, true])
  await test(`the message does not come back after a sign-in, ${isStorageFull ? 'also with a full storage' : 'with a record'}`, (t) => {
    /** The browser refuses to remove a part of the data of account a. */
    const refuse = () => {
      signIn('a');
      leaveAccount(true);
      const full = t.mock.method(page.localStorage, 'setItem', () => {
        throw new Error('Full.');
      });
      if (!isStorageFull) full.mock.restore();
      noteRefusedRemoval('a');
      full.mock.restore();
      assert.equal(refusedRemoval(), 'a');
    };
    refuse();
    signIn('a');
    rememberAccount(null);
    assert.equal(refusedRemoval(), null);
    for (const removes of [false, true]) {
      refuse();
      signIn('b');
      leaveAccount(removes);
      assert.equal(refusedRemoval(), null);
    }
  });

await test('a sign-in in another tab ends the message that only this page knows', (t) => {
  signIn('a');
  leaveAccount(true);
  const full = t.mock.method(page.localStorage, 'setItem', () => {
    throw new Error('Full.');
  });
  noteRefusedRemoval('a');
  full.mock.restore();
  assert.equal(refusedRemoval(), 'a');
  page.localStorage.setItem('notesapp.open-account', 'a');
  assert.equal(refusedRemoval(), null);
  page.localStorage.removeItem('notesapp.removed-work');
  page.localStorage.setItem('notesapp.open-account', 'ends');
  assert.equal(refusedRemoval(), null);
});
