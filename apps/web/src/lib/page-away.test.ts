import assert from 'node:assert/strict';
import test from 'node:test';
import { createAwayWatch } from './page-away.ts';

/** A page with a false clock. */
function openPage() {
  let now = 1_000_000;
  let returns = 0;
  const watch = createAwayWatch(
    () => now,
    () => {
      returns += 1;
    },
  );
  return {
    watch,
    returns: () => returns,
    now: () => now,
    look: (afterMs: number, visible: boolean) => {
      now += afterMs;
      watch.look(visible);
    },
  };
}

await test('a page on the screen that notes each beat never returns', () => {
  const { look, returns } = openPage();
  for (let beat = 0; beat < 20; beat += 1) look(15_000, true);
  assert.equal(returns(), 0);
});

await test('a device that slept with the page on the screen gives one return', () => {
  const { look, returns } = openPage();
  look(15_000, true);
  look(2 * 86_400_000, true);
  assert.equal(returns(), 1);
  look(10, true);
  assert.equal(returns(), 1);
});

await test('a hidden page returns only when it is on the screen again', () => {
  const { look, returns } = openPage();
  look(5_000, false);
  look(60_000, false);
  assert.equal(returns(), 0);
  look(1, true);
  assert.equal(returns(), 1);
});

await test('a short time in another tab is no return', () => {
  const { look, returns } = openPage();
  look(14_000, false);
  look(59_999, true);
  assert.equal(returns(), 0);
});

await test('a page that hides after a sleep was away from before the sleep', () => {
  const { look, returns, watch, now } = openPage();
  const before = now();
  look(86_400_000, false);
  assert.equal(watch.seenAt(), before);
  look(10, true);
  assert.equal(returns(), 1);
});

await test('a clock that goes back gives no return', () => {
  const { look, returns } = openPage();
  look(-3_600_000, true);
  look(15_000, true);
  assert.equal(returns(), 0);
});
