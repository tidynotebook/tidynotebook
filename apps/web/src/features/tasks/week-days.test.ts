import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCalendarDate } from '@tidynotebook/core';
import { countOfToday, stripDays, stripTitle } from './week-days.ts';

function dateOf(text: string) {
  const date = parseCalendarDate(text);
  assert.ok(date);
  return date;
}

await test('the first page starts with today and the next page follows it', () => {
  const today = dateOf('2026-12-24');
  assert.deepEqual(stripDays(today, 0)[0], {
    date: '2026-12-24',
    weekday: 'Thu',
    day: 24,
  });
  assert.equal(stripDays(today, 0).at(-1)?.date, '2026-12-30');
  assert.deepEqual(
    stripDays(today, 1).map(({ date }) => date),
    [
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
    ],
  );
});

await test('the title names the year only when it is another year', () => {
  const today = dateOf('2026-12-24');
  assert.equal(stripTitle(stripDays(today, 0), today), '24 Dec to 30 Dec');
  assert.equal(stripTitle(stripDays(today, 1), today), '31 Dec to 6 Jan 2027');
});

await test('the strip stops at the last day that a deadline can have', () => {
  const today = dateOf('9999-12-29');
  assert.deepEqual(
    stripDays(today, 0).map(({ date }) => date),
    ['9999-12-29', '9999-12-30', '9999-12-31'],
  );
  assert.equal(stripTitle(stripDays(today, 1), today), '');
});

await test('today counts the tasks that are still upcoming for another person', () => {
  assert.equal(
    countOfToday({ today: 2, upcoming: 1, allWorkspaces: false }),
    3,
  );
});

await test('today has no count when some of its tasks are not read', () => {
  assert.equal(
    countOfToday({ today: 1, upcoming: 0, allWorkspaces: true }),
    undefined,
  );
});
