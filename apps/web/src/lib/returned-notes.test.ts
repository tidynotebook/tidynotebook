import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  claimReturnedNotes,
  endReturnedWords,
  forgetReturnedNotes,
  noteReturn,
  onReturnedNotes,
  returnedCount,
  returnedWordsWait,
} from './returned-notes.ts';
import { returnedWorkMessage } from './returned-work-message.ts';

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
  assert.equal(returnedCount(place, 'notes'), 0);
  claimReturnedNotes({ ...place, workspaceId: 'other' });
  claimReturnedNotes({ ...place, accountId: 'other' });
  assert.equal(returnedCount(place, 'notes'), 0);
  claimReturnedNotes(place);
  assert.equal(returnedCount(place, 'notes'), 3);

  // Another tab has its own session settings and finds nothing to take.
  window.sessionStorage.clear();
  claimReturnedNotes(place);
  assert.equal(returnedCount(place, 'notes'), 0);

  noteReturn(place, 1);
  claimReturnedNotes(place);
  assert.equal(returnedCount(place, 'notes'), 1);
  forgetReturnedNotes(place);
  assert.equal(returnedCount(place, 'notes'), 0);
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
  assert.equal(returnedCount(place, 'notes'), 0);
});

await test('the message counts the notes and the tasks', () => {
  const start = 'The server did not have the newest state of';
  const refused =
    'If the server refuses a note, its text is in Needs attention.';
  assert.deepEqual(
    [
      { notes: 1, tasks: 0, kept: 0 },
      { notes: 3, tasks: 2, kept: 0 },
      { notes: 0, tasks: 1, kept: 1 },
      { notes: 0, tasks: 0, kept: 3 },
    ].map(returnedWorkMessage),
    [
      `${start} 1 note. This device sends it again. ${refused}`,
      `${start} 3 notes and 2 tasks. This device sends them again. ${refused}`,
      `${start} 1 task. This device sends it again. 1 task is only on this device. It is in Needs attention.`,
      '3 tasks are only on this device. They are in Needs attention.',
    ],
  );
});

await test('returned tasks have their own number, and no words wait for them', () => {
  noteReturn(place, 2, 'tasks');
  assert.equal(returnedWordsWait(place), false);
  claimReturnedNotes(place);
  assert.equal(returnedCount(place, 'tasks'), 2);
  assert.equal(returnedCount(place, 'notes'), 0);
  forgetReturnedNotes(place);
  assert.equal(returnedCount(place, 'tasks'), 0);
});
