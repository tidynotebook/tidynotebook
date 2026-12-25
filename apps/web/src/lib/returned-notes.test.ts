import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  claimReturnedNotes,
  endReturnedWords,
  forgetReturnedNotes,
  noteReturn,
  onReturnedNotes,
  returnedNotes,
  returnedNotesMessage,
  returnedWordsWait,
} from './returned-notes.ts';

const window = new Window({ url: 'https://notes.example.test' });
for (const [name, value] of Object.entries({
  window,
  document: window.document,
  Event: window.Event,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const place = { accountId: 'me', workspaceId: 'area' };

await test('one tab takes the message, and keeps it until the person closes it', () => {
  let told = 0;
  const stop = onReturnedNotes(() => (told += 1));
  noteReturn(place, 2);
  noteReturn(place, 1);
  assert.equal(returnedNotes(place), 0);
  claimReturnedNotes({ ...place, workspaceId: 'other' });
  claimReturnedNotes({ ...place, accountId: 'other' });
  assert.equal(returnedNotes(place), 0);
  claimReturnedNotes(place);
  assert.equal(returnedNotes(place), 3);

  // Another tab has its own session settings and finds nothing to take.
  window.sessionStorage.clear();
  claimReturnedNotes(place);
  assert.equal(returnedNotes(place), 0);

  noteReturn(place, 1);
  claimReturnedNotes(place);
  assert.equal(returnedNotes(place), 1);
  forgetReturnedNotes(place);
  assert.equal(returnedNotes(place), 0);
  assert.equal(told, 6);
  stop();
});

await test('the words wait until each has a version, also after the message closed', () => {
  assert.equal(returnedWordsWait(place), true);
  endReturnedWords(place);
  assert.equal(returnedWordsWait(place), false);
});

await test('a kept value that is no number shows no message', () => {
  window.localStorage.setItem('notesapp.returned-notes:me:area', 'many');
  claimReturnedNotes(place);
  assert.equal(returnedNotes(place), 0);
});

await test('the message names one note or more notes', () => {
  assert.match(returnedNotesMessage(1), /words of 1 note\. .* the note again/);
  assert.match(returnedNotesMessage(4), /words of 4 notes\. .* notes again/);
});
