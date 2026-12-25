import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completeTask,
  createTask,
  reopenTask,
  type TaskCompletion,
  type TaskDue,
} from '@tidynotebook/core';
import { taskAfterCompletion } from '../../lib/task-completion-selection.ts';
import {
  countForList,
  groupTaskRows,
  rowsForList,
  taskDestination,
  taskLists,
} from './lists.ts';

const now = Date.parse('2026-12-03T10:00:00Z');
const zoneOf = () => 'UTC';

function task(title: string, due: TaskDue | null, workspaceId = 'workspace') {
  const result = createTask(
    {
      id: title,
      title,
      occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
      position: 'a',
      due,
    },
    {
      accountId: 'account',
      workspaceId,
      role: 'owner',
      member: () => true,
      automaticId: null,
      grantId: null,
      clientId: null,
    },
  );
  assert.equal(result.kind, 'created');
  return result.task;
}

await test('a reopened occurrence names its destination when it leaves the current list', () => {
  const original = task('Pack the compass', { date: '2026-12-04' });
  const completed = completeTask(original, {
    completionId: 'done',
    occurrenceId: original.occurrenceId,
    accountId: 'account',
    role: 'owner',
    at: new Date(now).toISOString(),
    today: '2026-12-03',
  });
  assert.equal(completed.kind, 'completed');
  const reopened = reopenTask(
    completed.task,
    completed.completion,
    'done',
    'owner',
  );
  assert.equal(reopened.kind, 'reopened');
  assert.equal(
    taskDestination(
      reopened.task,
      'completed',
      'workspace',
      'account',
      now,
      zoneOf,
    )?.label,
    'Upcoming',
  );
  assert.equal(
    taskDestination(
      reopened.task,
      'upcoming',
      'workspace',
      'account',
      now,
      zoneOf,
    ),
    undefined,
  );
  assert.equal(
    taskDestination(reopened.task, 'upcoming', 'other', 'account', now, zoneOf)
      ?.label,
    'Upcoming',
  );
});

await test('Today keeps Overdue first and sorts inside each section', () => {
  const rows = rowsForList(
    'today',
    [
      task('Wash the bike', { date: '2026-12-02' }),
      task('Read the report', { date: '2026-12-03', time: '09:00' }),
      task('Book a table', { date: '2026-12-03', time: '12:00' }),
      task('File the receipt', { date: '2026-12-03' }),
    ],
    [],
    'account',
    now,
    zoneOf,
    'title-asc',
  );
  assert.deepEqual(
    groupTaskRows('today', rows, now, 'UTC', zoneOf).map(([label, items]) => [
      label,
      items.map(({ task }) => task.title),
    ]),
    [
      ['Overdue', ['Read the report', 'Wash the bike']],
      ['Today', ['Book a table', 'File the receipt']],
    ],
  );
});

await test('Upcoming keeps dates in order when deadlines are reversed', () => {
  const rows = rowsForList(
    'upcoming',
    [
      task('Wash the bike', { date: '2026-12-04', time: '09:00' }),
      task('Read the report', { date: '2026-12-04', time: '12:00' }),
      task('Book a table', { date: '2026-12-05' }),
    ],
    [],
    'account',
    now,
    zoneOf,
    'deadline-desc',
  );
  assert.deepEqual(
    groupTaskRows('upcoming', rows, now, 'UTC', zoneOf).map(
      ([label, items]) => [label, items.map(({ task }) => task.title)],
    ),
    [
      ['2026-12-04', ['Read the report', 'Wash the bike']],
      ['2026-12-05', ['Book a table']],
    ],
  );
});

await test('Assigned to me can place a task from the second page before the first page', () => {
  const first = [task('Call the dentist', null, 'workspace-2')];
  const second = [task('Book a table', null, 'workspace-3')];
  const rows = rowsForList(
    'assigned-to-me',
    [task('Add the receipt', null), ...first, ...second],
    [],
    'account',
    now,
    zoneOf,
    'title-asc',
  );
  assert.deepEqual(
    rows.map(({ task }) => task.title),
    ['Add the receipt', 'Book a table', 'Call the dentist'],
  );
});

await test('Completion selects the next visible task across sections or falls back', () => {
  const overdue = task('Wash the bike', { date: '2026-12-02' });
  const first = task('Book a table', { date: '2026-12-03' });
  const last = task('File the receipt', { date: '2026-12-03' });
  const rows = rowsForList(
    'today',
    [last, overdue, first],
    [],
    'account',
    now,
    zoneOf,
    'title-asc',
  );
  const before = groupTaskRows('today', rows, now, 'UTC', zoneOf).flatMap(
    ([, items]) => items.map(({ task }) => task),
  );
  assert.equal(taskAfterCompletion(before, [first, last], overdue), first);
  assert.equal(taskAfterCompletion(before, [overdue, first], last), first);
  assert.equal(taskAfterCompletion(before, [overdue], first), overdue);
  assert.equal(taskAfterCompletion([last], [], last), null);
  assert.equal(taskAfterCompletion(before, before, overdue), undefined);
  assert.equal(taskAfterCompletion([last], [last], overdue), undefined);
});

await test('the count of a list is the number of its rows', () => {
  const tasks = [
    task('No day', null),
    task('Late', { date: '2026-12-02' }),
    task('Today', { date: '2026-12-03' }),
    task('Later', { date: '2026-12-04' }),
    { ...task('Of another person', null), assigneeId: 'other' },
    { ...task('In Trash', null), trashedAt: '2026-12-01T00:00:00Z' },
    { ...task('Done', null), state: 'completed' as const },
  ];
  const counts = taskLists.flatMap(({ id }) => {
    if (id === 'completed') return [];
    const rows = rowsForList(id, tasks, [], 'account', now, zoneOf);
    const count = countForList(id, tasks, 'account', now, zoneOf);
    assert.equal(count, rows.length, id);
    return [count];
  });
  assert.deepEqual(counts, [2, 2, 1, 4, 1]);
});

await test('the newest completion is first, in each time zone', () => {
  const done = (id: string, completedAt: string): TaskCompletion => ({
    id,
    workspaceId: 'workspace',
    taskId: 'Water',
    occurrenceId: id,
    due: null,
    completedAt,
    completedBy: 'account',
  });
  // The server can write the times of another zone. The device writes UTC.
  const rows = rowsForList(
    'completed',
    [task('Water', null)],
    [
      done('first', '2026-12-03T12:00:00+05:30'),
      done('last', '2026-12-03T10:00:00.000Z'),
      done('second', '2026-12-03T14:30:00+05:30'),
    ],
    'account',
    now,
    zoneOf,
  );
  assert.deepEqual(
    rows.map(({ completion }) => completion?.id),
    ['last', 'second', 'first'],
  );
});
