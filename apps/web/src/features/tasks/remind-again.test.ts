import assert from 'node:assert/strict';
import test from 'node:test';
import type { Task, TaskReminder } from '@tidynotebook/core';
import { laterTimes, remindersToRepeat } from './remind-again.ts';

const zone = 'Europe/Berlin';
const at = (text: string) => Date.parse(`${text}+01:00`);
const absolute = (id: string, date: string, time: string): TaskReminder => ({
  id,
  kind: 'absolute',
  date,
  time,
  occurrenceId: 'occurrence',
  spent: false,
});
const taskWith = (...reminders: TaskReminder[]): Task => ({
  id: 'task',
  title: 'Call Ann',
  description: '',
  workspaceId: 'workspace',
  position: 'a',
  occurrenceId: 'occurrence',
  revision: 1,
  state: 'open',
  assigneeId: 'me',
  createdBy: 'me',
  createdByGrant: null,
  due: { date: '2026-12-04', time: '14:00' },
  repeat: null,
  priority: 4,
  reminders,
  source: null,
  trashedAt: null,
  trashToken: null,
});
const automatic: TaskReminder = { id: 'automatic', kind: 'automatic' };
const repeat = (task: Task, now: string, minutes: 0 | null = 0) =>
  remindersToRepeat(task, at(now), zone, minutes);

await test('the choices come with the reminder and stay for a day', () => {
  const task = taskWith(automatic);
  assert.equal(repeat(task, '2026-12-04T13:59'), null);
  assert.deepEqual(repeat(task, '2026-12-04T14:00'), {});
  assert.deepEqual(repeat(task, '2026-12-05T14:00'), {});
  assert.equal(repeat(task, '2026-12-05T14:01'), null);
});

await test('a task with no reminder, a later one or a closed state has no choices', () => {
  const now = '2026-12-04T15:00';
  assert.equal(repeat(taskWith(), now), null);
  assert.equal(repeat(taskWith(automatic), now, null), null);
  assert.equal(
    repeat(taskWith(automatic, absolute('late', '2026-12-04', '15:01')), now),
    null,
  );
  const done: Task = { ...taskWith(automatic), state: 'completed' };
  assert.equal(repeat(done, now), null);
});

await test('a reminder at a fixed time is replaced, so the list does not grow', () => {
  const task = taskWith(automatic, absolute('again', '2026-12-04', '15:00'));
  assert.deepEqual(repeat(task, '2026-12-04T15:10'), { replaceId: 'again' });
});

await test('a full list of reminders gets no new one', () => {
  const relative = Array.from({ length: 9 }, (_, index) => ({
    id: `before-${String(index)}`,
    kind: 'relative' as const,
    minutes: 10 * (index + 1),
  }));
  assert.equal(
    repeat(taskWith(automatic, ...relative), '2026-12-04T14:30'),
    null,
  );
});

await test('the times are in the zone of the task, and the evening is only later than one hour', () => {
  assert.deepEqual(laterTimes(at('2026-12-04T14:05'), zone), [
    { label: 'In 1 hour', date: '2026-12-04', time: '15:05' },
    { label: 'This evening', date: '2026-12-04', time: '18:00' },
    { label: 'Tomorrow morning', date: '2026-12-05', time: '09:00' },
  ]);
  assert.deepEqual(laterTimes(at('2026-12-04T17:00'), zone), [
    { label: 'In 1 hour', date: '2026-12-04', time: '18:00' },
    { label: 'Tomorrow morning', date: '2026-12-05', time: '09:00' },
  ]);
  assert.deepEqual(laterTimes(at('2026-12-31T23:30'), zone), [
    { label: 'In 1 hour', date: '2027-01-01', time: '00:30' },
    { label: 'Tomorrow morning', date: '2027-01-01', time: '09:00' },
  ]);
});

await test('one hour later is no choice when the clock goes back to the same time', () => {
  const now = Date.parse('2026-10-25T02:30:00+02:00');
  assert.deepEqual(
    laterTimes(now, zone).map(({ label }) => label),
    ['This evening', 'Tomorrow morning'],
  );
});
