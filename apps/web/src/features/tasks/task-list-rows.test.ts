import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completeTask,
  createTask,
  type TaskCompletion,
  type TaskDue,
} from '@tidynotebook/core';
import { taskKey, type CompletionFeedback } from './completion-feedback.ts';
import {
  headingMotion,
  isLongList,
  knownTaskRecords,
  openTaskRows,
  tabStopRow,
  taskListRows,
} from './task-list-rows.ts';

const now = Date.parse('2026-12-03T10:00:00Z');

function task(id: string, due: TaskDue | null = null) {
  const result = createTask(
    {
      id,
      title: id,
      occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
      position: id,
      due,
    },
    {
      accountId: 'account',
      workspaceId: 'workspace',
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

function completed(open: ReturnType<typeof task>) {
  const result = completeTask(open, {
    completionId: 'done-' + open.id,
    occurrenceId: open.occurrenceId,
    accountId: 'account',
    role: 'owner',
    at: new Date(now).toISOString(),
    today: '2026-12-03',
  });
  assert.equal(result.kind, 'completed');
  return { task: result.task, completion: result.completion };
}

await test('an older completion never hides what this device holds', () => {
  const reopened = task('reopened');
  const older = completed(reopened);
  const recent: TaskCompletion = {
    ...older.completion,
    id: 'recent',
    completedAt: '2026-12-03T09:00:00.000Z',
  };
  const other = completed(task('other'));
  const known = knownTaskRecords([reopened], [recent], [older, other]);
  assert.equal(known.tasks.get(taskKey(reopened)), reopened);
  assert.equal(known.tasks.get(taskKey(other.task)), other.task);
  assert.deepEqual([...known.completions.keys()], ['recent', 'done-other']);
});

await test('a row that leaves stays in its group and out of the group action', () => {
  const leaving = task('a', { date: '2026-12-01' });
  const stays = task('b', { date: '2026-12-02' });
  const attempts: CompletionFeedback['attempts'] = new Map([
    [
      taskKey(leaving),
      {
        task: leaving,
        phase: 'leaving' as const,
        completionId: 'done-a',
        mutationId: 'complete-a',
        save: () => Promise.resolve(true),
        reopen: () => Promise.resolve(true),
        onExit() {},
        saved: Promise.resolve(true),
        ready: true,
      },
    ],
  ]);
  const order = {
    list: 'today',
    known: knownTaskRecords([completed(leaving).task, stays], [], []),
    account: 'account',
    now,
    zone: 'UTC',
    zoneOf: () => 'UTC',
    sort: 'default',
  } as const;
  const { groups, openGroups } = taskListRows(
    order,
    openTaskRows(order),
    attempts,
  );
  const idsOf = (rows: Iterable<{ task: { id: string } }> = []) =>
    Array.from(rows, ({ task }) => task.id);
  assert.deepEqual(
    groups.map(([group, rows]) => [group, idsOf(rows)]),
    [['Overdue', ['a', 'b']]],
  );
  assert.deepEqual(idsOf(openGroups?.get('Overdue')), ['b']);
});

await test('a row of another workspace that the list lost stays also during Undo', () => {
  const lost = task('a', { date: '2026-12-01' });
  const order = {
    list: 'today',
    known: knownTaskRecords([], [], []),
    account: 'account',
    now,
    zone: 'UTC',
    zoneOf: () => 'UTC',
    sort: 'default',
  } as const;
  const count = (
    phase: 'checked' | 'leaving' | 'restoring' | 'hidden',
    space = 'workspace',
  ) =>
    taskListRows(
      order,
      openTaskRows(order),
      new Map([
        [
          taskKey(lost),
          {
            task: lost,
            phase,
            completionId: 'done-a',
            mutationId: 'complete-a',
            save: () => Promise.resolve(true),
            reopen: () => Promise.resolve(true),
            onExit() {},
            saved: Promise.resolve(true),
            ready: true,
          },
        ],
      ]),
      new Map([[space, 'owner']]),
    ).rows.length;
  assert.deepEqual(
    [count('checked'), count('leaving'), count('restoring'), count('hidden')],
    [1, 1, 1, 0],
  );
  assert.equal(count('restoring', 'other'), 0, 'the person lost the workspace');
});

await test('the list always has one tab stop', () => {
  const first = { task: task('first') };
  const done = completed(task('second'));
  const groups = [
    ['', [first]],
    ['Later', [done]],
  ] as const;
  const firstKey = taskKey(first.task);
  assert.equal(tabStopRow(groups, 'done-second', firstKey), 'done-second');
  assert.equal(tabStopRow(groups, 'row that left', firstKey), firstKey);
  assert.equal(tabStopRow(groups, 'row that left', 'not here'), firstKey);
  assert.equal(tabStopRow([], null, null), undefined);
});

await test('a heading stays while one of its rows stays', () => {
  assert.equal(headingMotion(['leaving', 'leaving']), 'leaving');
  assert.equal(headingMotion(['leaving', 'checked']), undefined);
  assert.equal(headingMotion(['restoring', undefined]), undefined);
});

await test('a list is long from 150 rows, counted over all of its groups', () => {
  const rows = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ task: task(`t${index}`) }));
  const split = (first: number, second: number) =>
    [
      ['2026-12-03', rows(first)],
      ['2026-12-04', rows(second)],
    ] as const;
  assert.equal(isLongList([]), false);
  assert.equal(isLongList([['', rows(149)]]), false);
  assert.equal(isLongList([['', rows(150)]]), true);
  assert.equal(isLongList(split(75, 74)), false);
  assert.equal(isLongList(split(75, 75)), true);
});
