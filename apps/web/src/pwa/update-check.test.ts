import assert from 'node:assert/strict';
import test from 'node:test';
import {
  startUpdateCheck,
  updateCheckIntervalMs,
  updateCheckThrottleMs,
} from './update-check.ts';

function harness(options: { readonly fails?: boolean } = {}) {
  let now = 0;
  let visible = true;
  let updates = 0;
  const visibility = new Set<() => void>();
  const online = new Set<() => void>();
  const timers = new Set<() => void>();
  const intervals: number[] = [];
  const add =
    (set: Set<() => void>) =>
    (listener: () => void): (() => void) => {
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    };
  const stop = startUpdateCheck({
    update: () => {
      updates += 1;
      return options.fails === true
        ? Promise.reject(new Error('offline'))
        : Promise.resolve();
    },
    visible: () => visible,
    now: () => now,
    onVisibilityChange: add(visibility),
    onOnline: add(online),
    every: (ms, listener) => {
      intervals.push(ms);
      return add(timers)(listener);
    },
  });
  const fire = (set: Set<() => void>): void => {
    for (const listener of [...set]) listener();
  };
  return {
    stop,
    updates: () => updates,
    intervals,
    pass: (ms: number) => {
      now += ms;
    },
    show: () => {
      visible = true;
      fire(visibility);
    },
    hide: () => {
      visible = false;
      fire(visibility);
    },
    online: () => fire(online),
    tick: () => fire(timers),
    listeners: () => visibility.size + online.size + timers.size,
  };
}

await test('a resumed application asks for a new worker', () => {
  const check = harness();
  check.pass(updateCheckThrottleMs);
  check.hide();
  check.show();
  assert.equal(check.updates(), 1);
});

await test('a second event inside the throttle does not ask again', () => {
  const check = harness();
  check.pass(updateCheckThrottleMs);
  check.show();
  check.pass(updateCheckThrottleMs - 1);
  check.show();
  check.online();
  assert.equal(check.updates(), 1);
  check.pass(1);
  check.online();
  assert.equal(check.updates(), 2);
});

await test('the page load counts as the first check', () => {
  const check = harness();
  check.show();
  assert.equal(check.updates(), 0);
});

await test('a visible application asks again on each interval', () => {
  const check = harness();
  assert.deepEqual(check.intervals, [updateCheckIntervalMs]);
  check.pass(updateCheckIntervalMs);
  check.tick();
  check.pass(updateCheckIntervalMs);
  check.tick();
  assert.equal(check.updates(), 2);
});

await test('a hidden application does not ask', () => {
  const check = harness();
  check.pass(updateCheckIntervalMs);
  check.hide();
  check.tick();
  check.online();
  assert.equal(check.updates(), 0);
});

await test('a failed request is ignored and the next check still runs', async () => {
  const check = harness({ fails: true });
  check.pass(updateCheckThrottleMs);
  check.show();
  await Promise.resolve();
  check.pass(updateCheckThrottleMs);
  check.show();
  assert.equal(check.updates(), 2);
});

await test('stop removes every listener', () => {
  const check = harness();
  check.stop();
  assert.equal(check.listeners(), 0);
});
