import assert from 'node:assert/strict';
import test from 'node:test';
import { taskChangeWords } from './task-change-words.ts';

await test('a task change that the server cannot process shows its typed words', () => {
  assert.deepEqual(
    taskChangeWords({
      command: {
        operation: 'updateTask',
        taskId: 'task',
        body: {
          mutationId: 'edit',
          deviceId: 'device',
          command: {
            kind: 'edit',
            fields: { title: 'Call the bank', description: 'Ask for a card' },
          },
        },
      },
      conflicts: [],
      failed: { count: 5, at: '2026-12-25T00:00:00.000Z' },
    }),
    {
      title: 'Call the bank',
      description: 'Ask for a card',
      cause: 'The server could not process this change after several tries.',
    },
  );
});

await test('a task change without words has a general title', () => {
  const { title, description, cause } = taskChangeWords({
    command: {
      operation: 'trashTask',
      taskId: 'task',
      body: {
        mutationId: 'trash',
        deviceId: 'device',
        seenRevision: 1,
        trashToken: 'token',
      },
    },
    conflicts: ['title'],
  });
  assert.equal(title, 'Task change');
  assert.equal(description, null);
  assert.equal(cause, 'These fields changed on another device: title.');
});
