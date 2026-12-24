import assert from 'node:assert/strict';
import test from 'node:test';
import { quickDates } from './schedule.ts';

const on = (day: number) =>
  Object.fromEntries(
    quickDates({ year: 2026, month: 12, day }).map(({ label, date }) => [
      label,
      date,
    ]),
  );

await test('the quick days of a weekday', () => {
  assert.deepEqual(on(23), {
    Today: '2026-12-23',
    Tomorrow: '2026-12-24',
    'This weekend': '2026-12-26',
    'Next week': '2026-12-28',
  });
});

await test('a day that has a nearer name shows once', () => {
  assert.deepEqual(Object.keys(on(25)), ['Today', 'Tomorrow', 'Next week']);
  assert.deepEqual(Object.keys(on(26)), ['Today', 'Tomorrow', 'Next week']);
  assert.deepEqual(on(27), { Today: '2026-12-27', Tomorrow: '2026-12-28' });
});

await test('next week can be in the next year', () => {
  assert.equal(on(31)['Next week'], '2027-01-04');
});
