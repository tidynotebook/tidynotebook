import assert from 'node:assert/strict';
import test from 'node:test';
import { createTask, type Task, type TaskDue } from '@tidynotebook/core';
import { sourceNote } from './note-source.ts';
import { noteTaskRows } from './note-task-rows.ts';

function task(
  id: string,
  url: string | null,
  due: TaskDue | null = null,
): Task {
  const result = createTask(
    {
      id,
      title: id,
      occurrenceId: '4a39f077-7946-4cf4-a19b-42b76605a729',
      position: id,
      due,
      ...(url === null ? {} : { source: { url } }),
    },
    {
      accountId: 'account',
      workspaceId: 'w1',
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

await test('a source link to a note of the same workspace is that note', () => {
  for (const [url, path] of [
    ['https://a.example/w/w1/notes/n1', '/w/w1/notes/n1'],
    ['http://10.0.0.2:8080/w/w1/notes/n1/', '/w/w1/notes/n1'],
    [
      'https://a.example/w/w1/notes/n1#heading-2-x-1',
      '/w/w1/notes/n1#heading-2-x-1',
    ],
    ['https://a.example/w/w2/notes/n1', null],
    ['https://a.example/w/w1/notes/n1/history', null],
    ['https://a.example/', null],
    ['javascript:/w/w1/notes/n1', null],
    [null, null],
  ] as const)
    assert.equal(sourceNote(task('a', url))?.path ?? null, path);
});

const note = 'https://a.example/w/w1/notes/n1';
const rows = (
  tasks: readonly Task[],
  day: string | null = null,
  kept: readonly string[] = [],
) => {
  const { open, completed, ofDay } = noteTaskRows(tasks, {
    fileId: 'n1',
    day,
    today: '2026-12-03',
    kept: new Set(kept),
  });
  const ids = (list: readonly Task[]) => list.map(({ id }) => id).join(' ');
  return [ids(open), ids(completed), ids(ofDay)];
};
const done = (item: Task): Task => ({ ...item, state: 'completed' });

await test('a note lists its own tasks, and keeps one completed here in place', () => {
  const tasks = [
    task('b', note),
    done(task('a', note)),
    task('c', 'https://a.example/w/w1/notes/n2'),
    { ...task('d', note), trashedAt: '2026-12-01T00:00:00Z' },
    task('e', null, { date: '2026-12-03' }),
  ];
  assert.deepEqual(rows(tasks), ['b', 'a', '']);
  assert.deepEqual(rows(tasks, null, ['a']), ['a b', '', '']);
});

await test('a daily note lists the tasks due that day, and today also the late ones', () => {
  const tasks = [
    task('late', null, { date: '2026-12-01' }),
    task('noon', null, { date: '2026-12-03', time: '12:00' }),
    task('nine', null, { date: '2026-12-03', time: '09:00' }),
    task('any', null, { date: '2026-12-03' }),
    task('next', null, { date: '2026-12-04' }),
    task('own', note, { date: '2026-12-03' }),
    done(task('done', null, { date: '2026-12-03' })),
  ];
  assert.deepEqual(rows(tasks, '2026-12-03'), [
    'own',
    '',
    'late nine noon any',
  ]);
  assert.deepEqual(rows(tasks, '2026-12-04'), ['own', '', 'next']);
  assert.deepEqual(rows(tasks, '2026-12-01'), ['own', '', 'late']);
});
