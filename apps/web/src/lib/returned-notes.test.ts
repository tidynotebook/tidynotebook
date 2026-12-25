import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  addReturnedNotes,
  forgetReturnedNotes,
  onReturnedNotes,
  returnedNotes,
  returnedNotesMessage,
} from './returned-notes.ts';

Object.defineProperty(globalThis, 'window', {
  value: new Window({ url: 'https://notes.example.test' }),
  configurable: true,
});
Object.defineProperty(globalThis, 'Event', {
  value: window.Event,
  configurable: true,
});

await test('the message counts the notes of one workspace until it closes', () => {
  let told = 0;
  const stop = onReturnedNotes(() => (told += 1));
  addReturnedNotes('me', 'area', 2);
  addReturnedNotes('me', 'area', 1);
  assert.equal(returnedNotes('me', 'area'), 3);
  assert.equal(returnedNotes('me', 'other'), 0);
  assert.equal(returnedNotes('other', 'area'), 0);
  forgetReturnedNotes('me', 'area');
  assert.equal(returnedNotes('me', 'area'), 0);
  assert.equal(told, 3);
  stop();
});

await test('a kept value that is no number shows no message', () => {
  window.localStorage.setItem('notesapp.returned-notes:me:area', 'many');
  assert.equal(returnedNotes('me', 'area'), 0);
});

await test('the message names one note or more notes', () => {
  assert.match(returnedNotesMessage(1), /words of 1 note\. .* the note again/);
  assert.match(returnedNotesMessage(4), /words of 4 notes\. .* notes again/);
});
