import assert from 'node:assert/strict';
import test from 'node:test';
import {
  floatingTimeAt,
  loadTaskParser,
  resolveTaskTime,
  type TaskReminder,
} from '@tidynotebook/core';
import {
  absoluteReminderTime,
  clockTime,
  firstBefore,
  firstMoment,
  remindersByTime,
  reminderProblem,
  timeBeforeDeadline,
} from './reminder-time.ts';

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

await test('a repeated local time shows its UTC offset', () => {
  const due = { date: '2026-11-01', time: '03:00' };
  const zone = 'America/New_York';
  assert.deepEqual(timeBeforeDeadline(due, 90, zone), {
    date: '2026-11-01',
    time: '01:30',
    offset: 'GMT-5',
  });
  assert.deepEqual(timeBeforeDeadline(due, 150, zone), {
    date: '2026-11-01',
    time: '01:30',
    offset: 'GMT-4',
  });
  assert.deepEqual(timeBeforeDeadline(due, 30, zone), {
    date: '2026-11-01',
    time: '02:30',
  });
});

await test('the time of a reminder takes the time words of the add line', async () => {
  const parser = await loadTaskParser();
  const read = (input: string) => clockTime(input, parser);
  for (const [input, time] of [
    ['13:30', '13:30'],
    ['5pm', '17:00'],
    [' 5:30 PM ', '17:30'],
    ['9:15', '09:15'],
    ['noon', '12:00'],
  ] as const)
    assert.equal(read(input), time, input);
  for (const input of ['', '5', '24:00', '25pm', 'call', '5pm Friday', 'daily'])
    assert.equal(read(input), undefined, input);
  assert.equal(clockTime('13:30', null), '13:30');
  assert.equal(clockTime('5pm', null), undefined);
});

const zone = 'Asia/Kolkata';
const due = { date: '2026-12-25', time: '20:00' };
const task = { due, repeat: null, reminders: [] };
const now = Date.parse('2026-12-25T13:59:00Z');
const at = (date: string, time: string, id = time): TaskReminder => ({
  kind: 'absolute',
  id,
  date,
  time,
  occurrenceId: 'one',
  spent: false,
});
const before = (minutes: number): TaskReminder => ({
  kind: 'relative',
  id: String(minutes),
  minutes,
});

await test('a reminder whose time is over has a message', () => {
  const problem = (reminder: TaskReminder, other = {}) =>
    reminderProblem(reminder, { ...task, ...other }, zone, now);
  assert.match(problem(at('2026-12-25', '08:00')) ?? '', /is over/);
  assert.match(problem(at('2026-12-25', '19:29')) ?? '', /is over/);
  assert.equal(problem(at('2026-12-25', '19:30')), undefined);
  assert.match(problem(before(1440)) ?? '', /is over/);
  assert.equal(problem(before(10)), undefined);
  // The next dates of the task still get this reminder.
  assert.equal(
    problem(before(1440), {
      repeat: { every: 1, unit: 'day', from: 'schedule' },
    }),
    undefined,
  );
});

await test('a new reminder starts with a time that the task can take', () => {
  const first = (now: number, ...taken: number[]) => {
    const { offset, amount } = firstBefore(
      { ...task, reminders: taken.map(before) },
      zone,
      now,
    );
    return offset === 'custom' ? `custom ${amount}` : offset;
  };
  const dayBefore = Date.parse('2026-12-24T13:59:00Z');
  assert.equal(first(dayBefore), '60');
  assert.equal(first(dayBefore, 60), '10');
  assert.equal(first(dayBefore, 0, 10, 60, 1440), 'custom 30');
  assert.equal(first(dayBefore, 0, 10, 60, 1440, 30, 5, 1, 2), 'custom 3');
  // Three minutes stay before the deadline.
  assert.equal(first(Date.parse('2026-12-25T14:27:00Z'), 0), 'custom 1');
  assert.equal(first(Date.parse('2026-12-25T14:31:00Z')), '60');
});

await test('the same reminder has a message', () => {
  const problem = (reminder: TaskReminder) =>
    reminderProblem(
      reminder,
      { ...task, reminders: [before(10), at('2026-12-26', '09:00')] },
      zone,
      now,
    );
  assert.match(problem({ ...before(10), id: 'new' }) ?? '', /already/);
  assert.match(problem(at('2026-12-26', '09:00', 'new')) ?? '', /already/);
  assert.equal(problem(before(5)), undefined);
  assert.equal(problem(at('2026-12-26', '09:30')), undefined);
});

await test('a reminder of an earlier date of a repeat does not stop a new one', () => {
  const earlier = { ...at('2026-12-26', '09:00'), spent: true };
  assert.equal(
    reminderProblem(
      at('2026-12-26', '09:00', 'new'),
      { ...task, reminders: [earlier] },
      zone,
      now,
    ),
    undefined,
  );
});

await test('the reminders are in the order of their time', () => {
  const automatic: TaskReminder = { kind: 'automatic', id: 'automatic' };
  const reminders = [
    automatic,
    at('2026-12-26', '09:00'),
    before(60),
    at('2026-12-25', '19:30'),
  ];
  const order = (minutes: 0 | null) =>
    remindersByTime({ due, reminders }, zone, minutes).map(({ id }) => id);
  assert.deepEqual(order(0), ['60', '19:30', 'automatic', '09:00']);
  // An automatic reminder that is off has no time.
  assert.deepEqual(order(null), ['60', '19:30', '09:00', 'automatic']);
  assert.deepEqual(
    remindersByTime(
      {
        due,
        reminders: [
          at('2026-12-25', '19:00', 'b'),
          at('2026-12-25', '19:00', 'a'),
        ],
      },
      zone,
      0,
    ).map(({ id }) => id),
    ['a', 'b'],
  );
});

await test('a new reminder at a time starts with a time that is not over', () => {
  const zone = 'Asia/Kolkata';
  const start = (
    local: string,
    due?: { date: string; time?: string },
    reminders: readonly TaskReminder[] = [],
  ) =>
    Object.values(
      firstMoment(
        { due: due ?? null, reminders, repeat: null },
        zone,
        Date.parse(`${local}:00+05:30`),
      ),
    ).join(' ');
  assert.equal(start('2026-12-30T07:15'), '2026-12-30 09:00');
  assert.equal(start('2026-12-30T09:00'), '2026-12-30 10:00');
  assert.equal(start('2026-12-30T21:50'), '2026-12-30 22:00');
  assert.equal(start('2026-12-31T23:10'), '2027-01-01 09:00');
  const due = { date: '2026-12-30', time: '18:30' };
  assert.equal(start('2026-12-29T21:50', due), '2026-12-30 18:30');
  assert.equal(start('2026-12-30T18:30', due), '2026-12-30 19:00');
  assert.equal(start('2027-01-05T12:20', due), '2027-01-05 13:00');
  assert.equal(
    start('2026-12-29T21:50', { date: '2026-12-30' }),
    '2026-12-30 09:00',
  );
  assert.equal(
    start('2026-12-29T21:50', due, [at('2026-12-30', '18:30')]),
    '2026-12-30 19:00',
  );
});
