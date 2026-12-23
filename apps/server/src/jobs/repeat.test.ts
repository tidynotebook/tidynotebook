/** Checks when the maintenance timers run their work. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as settle } from 'node:timers/promises';
import { repeat, repeatHourly } from './repeat.ts';

const minuteMs = 60_000;
const running = () => false;

await test('hourly work runs although each process stops before its first hour', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  let runs = 0;
  for (let start = 0; start < 6; start++) {
    const hourly = repeatHourly(async () => {
      runs += 1;
    }, running);
    t.mock.timers.tick(40 * minuteMs);
    hourly.cancel();
  }
  assert.equal(runs, 6);
});

await test('hourly work waits one minute after the start and then one hour', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  let runs = 0;
  const hourly = repeatHourly(async () => {
    runs += 1;
  }, running);
  t.mock.timers.tick(minuteMs - 1);
  assert.equal(runs, 0);
  t.mock.timers.tick(1);
  assert.equal(runs, 1);
  await settle();
  t.mock.timers.tick(60 * minuteMs - 1);
  assert.equal(runs, 1);
  t.mock.timers.tick(1);
  assert.equal(runs, 2);
  hourly.cancel();
});

await test('a cancel before or after the first run stops the timer', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  let runs = 0;
  const start = () =>
    repeatHourly(async () => {
      runs += 1;
    }, running);
  start().cancel();
  t.mock.timers.tick(120 * minuteMs);
  assert.equal(runs, 0);
  const second = start();
  t.mock.timers.tick(minuteMs);
  assert.equal(runs, 1);
  await settle();
  second.cancel();
  t.mock.timers.tick(120 * minuteMs);
  assert.equal(runs, 1);
});

await test('a run that is not finished gives no second run', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const first = Promise.withResolvers<void>();
  let runs = 0;
  const work = repeat(
    () => {
      runs += 1;
      return first.promise;
    },
    minuteMs,
    running,
  );
  t.mock.timers.tick(3 * minuteMs);
  assert.equal(runs, 1);
  first.resolve();
  await work.running();
  t.mock.timers.tick(minuteMs);
  assert.equal(runs, 2);
  work.cancel();
});
