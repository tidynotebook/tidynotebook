import assert from 'node:assert/strict';
import test from 'node:test';
import { dayLabel, deadlineLabel, openDeadline } from './date-labels.ts';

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

await test('the row and the form of an open task show the time zone of another person', () => {
  const place = { now, zone: 'Asia/Tokyo', displayZone: 'Asia/Kolkata' };
  assert.equal(
    openDeadline({ date: '2026-12-30', time: '10:00' }, place).words,
    'Wed 30 Dec, 10:00 UTC+9',
  );
  const late = { date: '2026-12-02', time: '10:00' };
  assert.equal(
    openDeadline(late, place).words,
    'Overdue, Wed 2 Dec, 10:00 UTC+9',
  );
  assert.equal(
    openDeadline(late, { ...place, zone: 'Asia/Kolkata' }).words,
    'Overdue, Wed 2 Dec, 10:00',
  );
});

await test('the displayed time offset is for the deadline date', () => {
  const due = { date: '2027-07-01', time: '10:00' };
  assert.equal(
    deadlineLabel(due, now, 'America/New_York', 'UTC', true),
    'Thu 1 Jul 2027, 10:00 UTC-4',
  );
});

await test('a day of another year shows its year', () => {
  assert.equal(dayLabel('2027-12-24', false, now), 'Fri 24 Dec 2027');
  assert.equal(dayLabel('2020-01-01', true, now), 'Wednesday 1 January 2020');
  assert.equal(dayLabel('2026-12-24', true, now), 'Thursday 24 December');
  assert.equal(
    deadlineLabel(
      { date: '2027-01-01' },
      Date.parse('2026-12-31T12:00Z'),
      'UTC',
    ),
    'Tomorrow',
  );
});
