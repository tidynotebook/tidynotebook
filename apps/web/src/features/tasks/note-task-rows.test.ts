import assert from 'node:assert/strict';
import test from 'node:test';
import { noteTaskAnswer } from './note-task-rows.ts';

const answer = {
  failed: false,
  loading: false,
  unreached: false,
  canWait: false,
};

await test('a server that gives no answer shows the sections below, and says nothing of the tasks', () => {
  assert.deepEqual(
    noteTaskAnswer({ ...answer, loading: true, unreached: true }),
    { isRead: true, isKnown: false },
  );
});

await test('the sections below wait for the tasks and for the day of the note', () => {
  const waits = { isRead: false, isKnown: false };
  assert.deepEqual(noteTaskAnswer({ ...answer, loading: true }), waits);
  assert.deepEqual(noteTaskAnswer({ ...answer, canWait: true }), waits);
  assert.deepEqual(noteTaskAnswer(answer), { isRead: true, isKnown: true });
});
