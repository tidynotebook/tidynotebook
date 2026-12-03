import assert from 'node:assert/strict';
import test from 'node:test';
import { createTask, type TaskDue } from '@notesapp/core';
import { groupTaskRows, rowsForList } from './lists.ts';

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
