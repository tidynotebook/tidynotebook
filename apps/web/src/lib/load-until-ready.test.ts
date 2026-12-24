import assert from 'node:assert/strict';
import test from 'node:test';
import { loadUntilReady } from './load-until-ready.ts';

const page = new EventTarget();
Object.defineProperty(globalThis, 'window', { value: page });

const settled = () => new Promise((resolve) => setImmediate(resolve));

await test('a failed load tries again after a wait and when the connection returns', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asked = 0;
  const failures: number[] = [];
  const arrived: string[] = [];
  loadUntilReady(
    async () => {
      asked += 1;
      if (asked < 4) throw new Error('offline');
      return 'module';
    },
    (value) => arrived.push(value),
    (count) => failures.push(count),
  );
  await settled();
  assert.equal(asked, 1);
  t.mock.timers.tick(1_000);
  await settled();
  assert.equal(asked, 2);
  t.mock.timers.tick(1_000);
  await settled();
  assert.equal(asked, 2);
  t.mock.timers.tick(1_000);
  await settled();
  assert.equal(asked, 3);
  page.dispatchEvent(new Event('online'));
  await settled();
  assert.deepEqual(arrived, ['module']);
  assert.deepEqual(failures, [1, 2, 3]);
  page.dispatchEvent(new Event('online'));
  t.mock.timers.tick(60_000);
  await settled();
  assert.equal(asked, 4);
});

await test('a stopped load gives nothing and asks no more', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let asked = 0;
  const arrived: string[] = [];
  const stopEarly = loadUntilReady(
    async () => 'late',
    (value) => arrived.push(value),
  );
  stopEarly();
  const stopFailed = loadUntilReady(
    async () => {
      asked += 1;
      throw new Error('offline');
    },
    (value) => arrived.push(value),
  );
  await settled();
  stopFailed();
  t.mock.timers.tick(60_000);
  page.dispatchEvent(new Event('online'));
  await settled();
  assert.equal(asked, 1);
  assert.deepEqual(arrived, []);
});
