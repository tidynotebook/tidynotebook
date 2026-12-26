import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import {
  lostTaskRefusal,
  type QueuedTaskCommand,
  type TaskDirectoryMember,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import {
  taskChangeText,
  taskChangeWords,
  waitingChanges,
} from './task-change-words.ts';

// The words have no year only while the day is in the year of the clock.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-25T10:00:00Z') });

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
const ana: TaskDirectoryMember = {
  accountId: 'ana',
  name: 'Ana',
  timeZone: 'UTC',
  owner: true,
};
const mia: TaskDirectoryMember = {
  accountId: 'mia',
  name: 'Mia',
  timeZone: 'UTC',
  owner: false,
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
        refusal: 'internal_error',
        conflicts: [],
        failed: { count: 5, at: '2026-12-25T00:00:00.000Z' },
      },
      'Old name',
      [],
      [],
    ),
    {
      title: 'Old name',
      lines: [
        'Name: Call the bank',
        'Description: Ask for a card',
        'Deadline: Sat 26 Dec, 09:00',
        'Priority: P1',
        'No assignee',
        'No repeat',
      ],
      cause: 'The server could not process this change after several tries.',
      typed: 'Call the bank\n\nAsk for a card',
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
      refusal: 'field_conflict',
      conflicts: ['title', 'assigneeId'],
    },
    undefined,
    [],
    [ana],
  );
  assert.equal(title, 'Task change');
  assert.deepEqual(lines, ['Move the task to Trash']);
  assert.equal(
    cause,
    'Changed in another tab or on another device: name, assignee.',
  );
});

await test('a task of only this device says that Apply again makes a new one', () => {
  const { title, lines, cause } = taskChangeWords(
    row(create, 1, lostTaskRefusal),
    undefined,
    [],
    [],
  );
  assert.equal(title, 'Call the bank');
  assert.deepEqual(lines, ['Deadline: Fri 25 Dec']);
  assert.equal(
    cause,
    'The server lost this task and could not take it back. It is only on this device. Apply again makes a new task.',
  );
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
  const { title, lines } = taskChangeWords(refused, undefined, waiting, []);
  assert.equal(title, 'Call the bank');
  assert.deepEqual(lines, [
    'Deadline: Fri 25 Dec',
    'Description: Ask for a card',
  ]);
  assert.deepEqual(
    waitingChanges(row(edit({ title: 'One' }), 1, 'internal_error'), [
      row(edit({ title: 'Two' }), 2),
    ]),
    [],
  );
});

await test('a change of a description shows only its changed lines', () => {
  const command = {
    ...edit({ description: 'Bring\n- [x] One' }),
    before: 'Cake\nBring\n- [ ] One',
  };
  assert.deepEqual(
    taskChangeWords(
      { command, refusal: 'field_conflict', conflicts: ['description'] },
      'Party',
      [],
      [],
    ).lines,
    ['Removed from the description: Cake', 'Description: - [x] One'],
  );
});

await test('a refused change says why', () => {
  const causeOf = (
    refusal: string,
    command = edit({ title: 'Call' }),
    members = [ana, mia],
  ) =>
    taskChangeWords(
      { command, refusal, conflicts: [] },
      'Call the bank',
      [],
      members,
    ).cause;
  const unknown = 'The task could not accept this change.';
  const left = 'The new assignee is not a member of this workspace.';
  assert.match(causeOf('trashed'), /^The task is in Trash\./);
  assert.match(causeOf('permission'), /^Your role /);
  assert.equal(causeOf('invalid', edit({ assigneeId: 'tom' })), left);
  assert.equal(
    causeOf('invalid', {
      ...create,
      body: { ...create.body, assigneeId: 'tom' },
    }),
    left,
  );
  assert.equal(causeOf('invalid', edit({ assigneeId: 'mia' })), unknown);
  assert.equal(causeOf('invalid', edit({ assigneeId: null })), unknown);
  assert.equal(causeOf('invalid', edit({ assigneeId: 'tom' }), []), unknown);
  assert.equal(causeOf('a_new_reason'), unknown);
});

await test('a conflict can come from another person only when there is one', () => {
  const wordsFor = (members: readonly TaskDirectoryMember[]) =>
    taskChangeWords(
      {
        command: edit({ assigneeId: 'mia' }),
        refusal: 'field_conflict',
        conflicts: ['assigneeId'],
      },
      'Call the bank',
      [],
      members,
    );
  assert.equal(
    wordsFor([ana]).cause,
    'Changed in another tab or on another device: assignee.',
  );
  assert.deepEqual(wordsFor([ana, mia]), {
    title: 'Call the bank',
    lines: ['Assignee: Mia'],
    cause:
      'Changed by another person, in another tab or on another device: assignee.',
    typed: '',
  });
});

await test('words that are too long say so, and the person can copy all of them', () => {
  const name = 'a'.repeat(501);
  const told = taskChangeWords(
    row(edit({ title: name }), 1, 'invalid'),
    'Call the bank',
    [edit({ description: 'Later words' })],
    [ana],
  );
  assert.match(told.cause, /^The name has more than 500 characters\./);
  assert.equal(told.typed, `${name}\n\nLater words`);
  assert.match(
    taskChangeWords(
      row(edit({ description: 'a'.repeat(10_001) }), 1, 'invalid_request'),
      'Call the bank',
      [],
      [ana],
    ).cause,
    /^The description has more than 10,000 characters\./,
  );
});

await test('the text of a change holds the complete description', () => {
  const change = edit({ description: 'Same line\nNew line' });
  assert.ok(change.operation === 'updateTask');
  assert.equal(
    taskChangeText(
      { ...change, before: 'Same line\nOld line' },
      'Call the bank',
    ),
    'Task: Call the bank\n\nDescription: Same line\nNew line',
  );
  assert.equal(
    taskChangeText(
      {
        operation: 'completeTask',
        taskId: 'task',
        body: {
          mutationId: 'done',
          deviceId: 'device',
          seenRevision: 1,
          occurrenceId: 'occurrence',
          completionId: 'completion',
        },
      },
      'Call the bank',
    ),
    'Task: Call the bank\n\nComplete the task',
  );
});
