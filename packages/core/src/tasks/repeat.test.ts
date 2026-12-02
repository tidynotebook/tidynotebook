import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCalendarDate } from '../dates/calendar.ts';
import {
  monthlyWeekdayOf,
  nextOccurrence,
  occurrenceOnOrAfter,
  type RepeatRule,
} from './repeat.ts';

await test('the monthly weekday preset matches the selected date', () => {
  for (const [date, weekday, ordinal] of [
    ['2026-12-01', 2, 1],
    ['2026-12-08', 2, 2],
    ['2026-12-15', 2, 3],
    ['2026-12-22', 2, 4],
    ['2026-12-29', 2, 'last'],
    ['2027-01-26', 2, 'last'],
    ['2027-01-31', 7, 'last'],
  ] as const) {
    const anchor = parseCalendarDate(date);
    assert.ok(anchor);
    const on = monthlyWeekdayOf(anchor);
    assert.deepEqual(on, { weekday, ordinal }, date);
    assert.equal(
      occurrenceOnOrAfter(
        { pattern: { frequency: 'monthly', on }, anchor: date, interval: 1 },
        date,
      ),
      date,
    );
  }
});

await test('a second Tuesday advances from the calendar anchor and skips missed months', () => {
  const rule: RepeatRule = {
    pattern: { frequency: 'monthly', on: { weekday: 2, ordinal: 2 } },
    anchor: '2026-12-08',
    interval: 1,
  };
  assert.equal(occurrenceOnOrAfter(rule, '2026-11-30'), '2026-12-08');
  assert.equal(nextOccurrence(rule, '2026-12-08', '2026-12-08'), '2027-01-12');
  assert.equal(nextOccurrence(rule, '2026-12-08', '2027-05-11'), '2027-05-11');
});

await test('a monthly deadline returns to day 31 after February', () => {
  const rule: RepeatRule = {
    pattern: { frequency: 'monthly', on: { day: 31 } },
    anchor: '2027-01-31',
    interval: 1,
    until: '2027-03-31',
  };
  assert.equal(nextOccurrence(rule, rule.anchor, rule.anchor), '2027-02-28');
  assert.equal(nextOccurrence(rule, '2027-02-28', '2027-03-01'), '2027-03-31');
  assert.equal(nextOccurrence(rule, '2027-03-31', '2027-03-31'), null);
});
