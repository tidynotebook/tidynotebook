import assert from 'node:assert/strict';
import test from 'node:test';
import {
  followOffline,
  offlineSignDelayMs,
  showsOffline,
} from './offline-sign.ts';

const facts = {
  online: true,
  state: { kind: 'in-step' },
  needsAttention: false,
} as const;

await test('the sign means only that the device is offline', () => {
  assert.equal(showsOffline(facts), false);
  assert.equal(showsOffline({ ...facts, state: { kind: 'sending' } }), false);
  assert.equal(showsOffline({ ...facts, online: false }), true);
  assert.equal(showsOffline({ ...facts, state: { kind: 'waiting' } }), true);
});

await test('a problem takes the place of the sign', () => {
  assert.equal(
    showsOffline({ ...facts, online: false, needsAttention: true }),
    false,
  );
});

await test('a short loss of the connection shows no sign', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const seen: boolean[] = [];
  const end = followOffline((shown) => seen.push(shown));
  t.mock.timers.tick(offlineSignDelayMs - 1);
  end();
  t.mock.timers.tick(offlineSignDelayMs);
  assert.equal(seen.includes(true), false);
});

await test('the sign comes one time and goes at once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const seen: boolean[] = [];
  const end = followOffline((shown) => seen.push(shown));
  t.mock.timers.tick(offlineSignDelayMs * 10);
  assert.deepEqual(seen, [true]);
  end();
  assert.deepEqual(seen, [true, false]);
});
