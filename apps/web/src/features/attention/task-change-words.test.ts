import assert from 'node:assert/strict';
import test from 'node:test';
import type { QueuedTaskCommand, TaskQueueEntry } from '@tidynotebook/sync';
import { taskChangeWords, waitingChanges } from './task-change-words.ts';

const now = Date.parse('2026-12-25T10:00:00Z');
type Edit = Extract<
  Extract<QueuedTaskCommand, { operation: 'updateTask' }>['body']['command'],
  { kind: 'edit' }
>['fields'];

const edit = (fields: Edit): QueuedTaskCommand => ({
  operation: 'updateTask',
  taskId: 'task',
  body: {
    mutationId: 'edit',
    deviceId: 'device',
    command: { kind: 'edit', fields },
  },
});
const create: QueuedTaskCommand = {
  operation: 'createTask',
  body: {
    mutationId: 'create',
    deviceId: 'device',
    id: 'task',
    occurrenceId: 'occurrence',
    position: 'a',
    title: 'Call the bank',
    due: { date: '2026-12-25' },
    priority: 4,
  },
};
const row = (
  command: QueuedTaskCommand,
  sequence: number,
  refusal: string | null = null,
): TaskQueueEntry => ({
  command,
  sequence,
  mutationId: `row-${String(sequence)}`,
  digest: 'digest',
  refusal,
  conflicts: [],
});

await test('a task change names its task and every value that the person chose', () => {
  assert.deepEqual(
    taskChangeWords(
      {
        command: edit({
          title: 'Call the bank',
          description: 'Ask for a card',
          due: { date: '2026-12-26', time: '09:00' },
          priority: 1,
          assigneeId: null,
          repeat: null,
        }),
        conflicts: [],
        failed: { count: 5, at: '2026-12-25T00:00:00.000Z' },
      },
      'Old name',
      [],
      now,
    ),
    {
      title: 'Old name',
      lines: [
        'Name: Call the bank',
        'Description: Ask for a card',
        'Deadline: Tomorrow, 09:00',
        'Priority 1',
        'No assignee',
        'No repeat',
      ],
      cause: 'The server could not process this change after several tries.',
    },
  );
});

await test('a change without words says what it does, and a conflict names the fields', () => {
  const { title, lines, cause } = taskChangeWords(
    {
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
      conflicts: ['title', 'assigneeId'],
    },
    undefined,
    [],
    now,
  );
  assert.equal(title, 'Task change');
  assert.deepEqual(lines, ['Move the task to Trash']);
  assert.equal(cause, 'Changed on another device: name, assignee.');
});

await test('a refused new task also shows the later words that wait for it', () => {
  const refused = row(create, 1, 'invalid');
  const other = { ...edit({ title: 'Other' }), taskId: 'other' };
  const waiting = waitingChanges(refused, [
    refused,
    row(edit({ description: 'Ask for a card' }), 2),
    row(other, 3),
    row(edit({ title: 'Refused' }), 4, 'field_conflict'),
  ]);
  const { title, lines } = taskChangeWords(refused, undefined, waiting, now);
  assert.equal(title, 'Call the bank');
  assert.deepEqual(lines, ['Deadline: Today', 'Description: Ask for a card']);
  assert.deepEqual(
    waitingChanges(row(edit({ title: 'One' }), 1, 'internal_error'), [
      row(edit({ title: 'Two' }), 2),
    ]),
    [],
  );
});
