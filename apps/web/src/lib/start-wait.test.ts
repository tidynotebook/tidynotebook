import assert from 'node:assert/strict';
import test from 'node:test';
import { pageWaitMs, settlesWithin } from './start-wait.ts';

await test('an answer or a failure in time ends the wait', async () => {
  assert.equal(await settlesWithin(Promise.resolve('list'), 1_000), true);
  assert.equal(await settlesWithin(Promise.reject(new Error()), 1_000), true);
});

await test('a request with no answer ends the wait after the time', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waited = settlesWithin(new Promise(() => undefined), 2_000);
  t.mock.timers.tick(2_000);
  assert.equal(await waited, false);
});

await test('a slow document leaves the first request the shortest wait', () => {
  assert.equal(pageWaitMs(300), 1_700);
  assert.equal(pageWaitMs(2_400), 500);
});
