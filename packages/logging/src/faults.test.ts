import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFailureStreaks,
  createOutageWatch,
  createRepeatLimit,
  faultCode,
} from './faults.ts';

const minute = 60_000;

const contents = [
  'person@example.com',
  '/home/person/diary.md',
  'tnb_live_4f9a8b7c6d5e4f3a2b1c',
  "select * from notes where title = 'diary'",
  '203.0.113.7',
  'DIARY',
  'A1B2C',
  '90210',
  '10001',
  '28000 person@example.com',
  'ECONNREFUSED 203.0.113.7:5432',
  '',
];

await test('no field of an error lets out a value that is no known code', () => {
  for (const value of contents) {
    const cause = Object.assign(new Error(value), { code: value });
    for (const error of [
      value,
      new Error(value),
      cause,
      Object.assign(new Error(value), { code: value, severity: 'ERROR' }),
      Object.assign(new Error(value), { sqlState: value }),
      Object.assign(new Error(value), { name: value, detail: value }),
      new Error(value, { cause }),
      new AggregateError([cause], value),
    ])
      assert.equal(faultCode(error), null, value);
  }
  assert.equal(faultCode({ code: { toString: () => '28000' } }), null);
});

await test('a SQLSTATE counts only from the database driver', () => {
  assert.equal(faultCode({ code: '28000' }), null);
  assert.deepEqual(faultCode({ code: '28000', severity: 'FATAL' }), {
    code: '28000',
    outage: true,
  });
  assert.deepEqual(faultCode({ sqlState: '23505' }), {
    code: '23505',
    outage: false,
  });
});

await test('the code of a wrapped failure is found, also in a loop of causes', () => {
  const refused = Object.assign(new Error('x'), { code: 'ECONNREFUSED' });
  const expected = { code: 'ECONNREFUSED', outage: true };
  assert.deepEqual(faultCode(new AggregateError([refused])), expected);
  assert.deepEqual(faultCode(new Error('x', { cause: refused })), expected);
  const loop = new Error('x');
  loop.cause = loop;
  assert.equal(faultCode(loop), null);
});

await test('a short outage is not reported, and one that lasts or comes back is', () => {
  const short = createOutageWatch();
  for (let time = 0; time < 3 * minute; time += 1000)
    assert.equal(short.failed(time), false);
  assert.equal(short.failed(3 * minute), true);

  const rare = createOutageWatch();
  assert.equal(rare.failed(0), false);
  assert.equal(rare.failed(50 * minute), true);

  const apart = createOutageWatch();
  assert.equal(apart.failed(0), false);
  assert.equal(apart.failed(60 * minute), false);
});

await test('an outage that never ends is reported at each failure after its start', () => {
  for (const every of [1000, 10_000, 59 * minute]) {
    const watch = createOutageWatch();
    for (let time = 0; time < 5 * 60 * minute; time += every)
      assert.equal(watch.failed(time), time >= 3 * minute, String(every));
  }
});

await test('a job is reported when it fails for three minutes without a success', () => {
  const streaks = createFailureStreaks<'fast' | 'hourly'>();
  assert.equal(streaks.failed('fast', 0), false);
  assert.equal(streaks.failed('fast', 3 * minute - 1), false);
  streaks.succeeded('fast');
  assert.equal(streaks.failed('fast', 3 * minute), false);
  assert.equal(streaks.failed('hourly', 3 * minute), false);
  assert.equal(streaks.failed('fast', 6 * minute), true);
  assert.equal(streaks.failed('fast', 600 * minute), true);
  assert.equal(streaks.failed('hourly', 63 * minute), true);
});

await test('one fault passes once an hour, and again when it comes back', () => {
  const admit = createRepeatLimit();
  assert.equal(admit('a', 0), true);
  assert.equal(admit('a', 59 * minute), false);
  assert.equal(admit('b', 59 * minute), true);
  assert.equal(admit('a', 60 * minute), true);
});

await test('the daily limit holds when many faults come at once', () => {
  const admit = createRepeatLimit(30);
  const day = 24 * 60 * minute;
  const passed = (from: number) =>
    Array.from({ length: 10_000 }, (_, index) =>
      admit(`fault ${String(index)}`, from + index),
    ).filter(Boolean).length;
  assert.equal(passed(0), 30);
  assert.equal(passed(day), 30);
});

await test('the limit forgets the oldest fault, so its memory has an end', () => {
  const admit = createRepeatLimit();
  for (let index = 0; index <= 100; index += 1)
    assert.equal(admit(`fault ${String(index)}`, index), true);
  assert.equal(admit('fault 1', 200), false);
  assert.equal(admit('fault 0', 200), true);
});
