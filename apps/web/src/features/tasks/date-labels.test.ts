import assert from 'node:assert/strict';
import test from 'node:test';
import { deadlineLabel } from './date-labels.ts';

const now = Date.parse('2026-12-03T19:20:00Z');

await test('deadlines in the page time zone use the same day as the page', () => {
  const zone = 'Asia/Kolkata';
  assert.equal(deadlineLabel({ date: '2026-12-04' }, now, zone, zone), 'Today');
  assert.equal(
    deadlineLabel({ date: '2026-12-05', time: '08:00' }, now, zone, zone, true),
    'Tomorrow, 08:00',
  );
});

await test('deadlines in another time zone use their explicit date', () => {
  const due = { date: '2026-12-03', time: '09:30' };
  assert.equal(
    deadlineLabel(due, now, 'UTC', 'Asia/Kolkata'),
    'Thu 3 Dec, 09:30',
  );
  assert.equal(
    deadlineLabel(due, now, 'UTC', 'Asia/Kolkata', true),
    'Thu 3 Dec, 09:30 UTC',
  );
  assert.equal(
    deadlineLabel({ date: '2026-12-04' }, now, 'UTC', 'Asia/Kolkata', true),
    'Fri 4 Dec',
  );
});

await test('the displayed time offset is for the deadline date', () => {
  const due = { date: '2027-07-01', time: '10:00' };
  assert.equal(
    deadlineLabel(due, now, 'America/New_York', 'UTC', true),
    'Thu 1 Jul, 10:00 UTC-4',
  );
});
