import assert from 'node:assert/strict';
import test from 'node:test';
import { floatingTimeAt, resolveTaskTime } from '@notesapp/core';
import { absoluteReminderTime } from './reminder-time.ts';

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
