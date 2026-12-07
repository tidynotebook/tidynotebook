import assert from 'node:assert/strict';
import test from 'node:test';
import { floatingTimeAt, resolveTaskTime } from '@notesapp/core';
import { absoluteReminderTime, timeBeforeDeadline } from './reminder-time.ts';

await test('reminder date and 24 hour time round trip in the task time zone', () => {
  const zone = 'Asia/Kolkata';
  const chosen = absoluteReminderTime('2026-12-01', ' 13:30 ');
  assert.deepEqual(chosen, { date: '2026-12-01', time: '13:30' });
  assert.ok(chosen);
  const instant = resolveTaskTime(chosen.date, chosen.time, zone);
  assert.equal(instant, Date.parse('2026-12-01T08:00:00Z'));
  assert.ok(instant !== null);
  assert.deepEqual(floatingTimeAt(instant, zone), chosen);
});

await test('a reminder needs a calendar date and a 24 hour time', () => {
  assert.equal(absoluteReminderTime('', '13:30'), undefined);
  assert.equal(absoluteReminderTime('2026-12-01', '1:30 PM'), undefined);
  assert.equal(absoluteReminderTime('2026-12-01', '24:00'), undefined);
  assert.equal(absoluteReminderTime('2026-12-01', ''), undefined);
});

await test('the time before a deadline follows the task time zone and the day change', () => {
  const due = { date: '2026-12-01', time: '09:30' };
  assert.deepEqual(timeBeforeDeadline(due, 60, 'Asia/Kolkata'), {
    date: '2026-12-01',
    time: '08:30',
  });
  assert.deepEqual(timeBeforeDeadline(due, 1440, 'Asia/Kolkata'), {
    date: '2026-11-30',
    time: '09:30',
  });
  assert.deepEqual(
    timeBeforeDeadline(
      { date: '2026-03-08', time: '04:00' },
      120,
      'America/New_York',
    ),
    { date: '2026-03-08', time: '01:00' },
  );
  assert.equal(timeBeforeDeadline({ date: '2026-12-01' }, 60, 'UTC'), null);
});
