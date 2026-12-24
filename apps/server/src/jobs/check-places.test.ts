import assert from 'node:assert/strict';
import test from 'node:test';
import { isOperationalError } from '@tidynotebook/core';
import { createCheckPlaces } from './check-places.ts';

const settle = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

await test('no more checks than the places run at the same time', async () => {
  const run = createCheckPlaces(2, 60_000);
  let running = 0;
  let most = 0;
  const order: number[] = [];
  await Promise.all(
    Array.from({ length: 6 }, (_, index) =>
      run(async () => {
        order.push(index);
        running += 1;
        most = Math.max(most, running);
        await settle();
        running -= 1;
      }),
    ),
  );
  assert.equal(most, 2);
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5]);
});

await test('a check that waits too long is refused, and a failed one frees its place', async () => {
  const run = createCheckPlaces(1, 5);
  const held = Promise.withResolvers<never>();
  const first = run(() => held.promise);
  await assert.rejects(
    run(() => Promise.resolve('late')),
    (error) => isOperationalError(error) && error.kind === 'capacity',
  );
  held.reject(new Error('failed'));
  await assert.rejects(first, /failed/);
  assert.equal(await run(() => Promise.resolve('next')), 'next');
});
