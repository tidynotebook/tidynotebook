import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fullListAgeMs,
  msUntilRevalidate,
  revalidateIntervalMs,
  shouldRevalidate,
} from './revalidate.ts';

await test('the first background read always runs', () => {
  assert.equal(shouldRevalidate(null, 0), true);
  assert.equal(shouldRevalidate(null, 1_000_000), true);
});

await test('a second read waits out the quiet period', () => {
  assert.equal(shouldRevalidate(1000, 1000), false);
  assert.equal(shouldRevalidate(1000, 1000 + revalidateIntervalMs - 1), false);
  assert.equal(shouldRevalidate(1000, 1000 + revalidateIntervalMs), true);
});

await test('a clock that moves backwards releases the quiet period', () => {
  // A person can set the device clock back. Holding the period against a
  // reading from the future would stop every later read of the session.
  assert.equal(shouldRevalidate(10_000, 500), true);
});

await test('a held read states the wait it still has', () => {
  assert.equal(msUntilRevalidate(null, 0), 0);
  assert.equal(msUntilRevalidate(1000, 1000), revalidateIntervalMs);
  assert.equal(
    msUntilRevalidate(1000, 1000 + 2000),
    revalidateIntervalMs - 2000,
  );
  assert.equal(msUntilRevalidate(1000, 1000 + revalidateIntervalMs), 0);
  // A clock that moves backwards releases the period here too.
  assert.equal(msUntilRevalidate(10_000, 500), 0);
});

await test('the full lists of many devices do not end at one time', () => {
  assert.equal(fullListAgeMs(0), 50 * 60_000);
  assert.equal(fullListAgeMs(1), 70 * 60_000);
});
