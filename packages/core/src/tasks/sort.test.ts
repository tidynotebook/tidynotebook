import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task } from './model.ts';
import { compareTasks } from './sort.ts';
import { isTaskListSorts, type TaskListSort } from './sort-choice.ts';

function task(id: string, fields: Partial<Task>): Task {
  return {
    id,
    workspaceId: 'workspace',
    title: id,
    description: '',
    due: null,
    priority: 4,
    assigneeId: null,
    repeat: null,
    revision: 1,
    state: 'open',
    occurrenceId: id,
    position: id,
    source: null,
    createdBy: 'account',
    createdByGrant: null,
    trashedAt: null,
    trashToken: null,
    reminders: [],
    ...fields,
  };
}

const tasks = [
  task('a', {
    title: 'Box 10',
    due: { date: '2026-12-04', time: '09:00' },
    priority: 3,
    createdAt: '2026-12-03T00:00:00Z',
  }),
  task('b', {
    title: 'box 2',
    due: { date: '2026-12-04' },
    priority: 1,
    createdAt: '2026-12-02T00:00:00Z',
  }),
  task('c', { title: 'Box 1', createdAt: '2026-12-01T00:00:00Z' }),
  task('d', { title: 'Album', due: { date: '2026-12-05' } }),
];

const cases: readonly [TaskListSort, string][] = [
  ['default', 'abdc'],
  ['deadline-asc', 'abdc'],
  ['deadline-desc', 'dbac'],
  ['priority-asc', 'bacd'],
  ['priority-desc', 'abcd'],
  ['added-asc', 'cbad'],
  ['added-desc', 'abcd'],
  ['title-asc', 'dcba'],
  ['title-desc', 'abcd'],
];

for (const [sort, expected] of cases) {
  await test(`task order for ${sort}`, () => {
    assert.equal(
      tasks
        .toSorted((a, b) => compareTasks(a, b, sort))
        .map(({ id }) => id)
        .join(''),
      expected,
    );
  });
}

await test('ties use date added, then ID in either direction', () => {
  const tied = [
    task('a', {
      title: 'Box',
      position: 'a',
      createdAt: '2026-12-03T00:00:00Z',
    }),
    task('c', {
      title: 'box',
      position: 'b',
      createdAt: '2026-12-01T00:00:00Z',
    }),
    task('b', {
      title: 'BOX',
      position: 'z',
      createdAt: '2026-12-01T00:00:00Z',
    }),
  ];
  for (const sort of ['default', 'title-asc', 'title-desc'] as const) {
    assert.deepEqual(
      tied.toSorted((a, b) => compareTasks(a, b, sort)).map(({ id }) => id),
      ['b', 'c', 'a'],
    );
  }
  assert.deepEqual(
    tied
      .toSorted((a, b) => compareTasks(a, b, 'added-desc'))
      .map(({ id }) => id),
    ['a', 'b', 'c'],
  );
});

await test('creation times within one millisecond keep their order', () => {
  const later = task('a', { createdAt: '2026-12-03T10:00:00.123456Z' });
  const earlier = task('b', { createdAt: '2026-12-03T10:00:00.123455Z' });
  assert.ok(compareTasks(later, earlier, 'default') > 0);
  assert.ok(compareTasks(later, earlier, 'added-desc') < 0);
});

await test('stored choices name a supported list and sort', () => {
  assert.equal(
    isTaskListSorts({ today: 'deadline-desc', inbox: 'added-asc' }),
    true,
  );
  assert.equal(isTaskListSorts({ inbox: 'deadline-asc' }), false);
  assert.equal(isTaskListSorts({ completed: 'title-asc' }), false);
  assert.equal(isTaskListSorts({ upcoming: 'manual' }), false);
});
