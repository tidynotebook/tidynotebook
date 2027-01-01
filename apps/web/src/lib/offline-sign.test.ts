import assert from 'node:assert/strict';
import test from 'node:test';
import {
  connectionView,
  followOffline,
  offlineNoteLine,
  offlineSignDelayMs,
  reconnectingNoteLine,
} from './offline-sign.ts';

const facts = {
  online: true,
  state: { kind: 'in-step' },
  live: null,
  needsAttention: false,
} as const;
const waiting = { kind: 'waiting' } as const;
const quiet = { offline: false, line: null };

await test('the sign means only that the device is offline', () => {
  assert.deepEqual(connectionView(facts), quiet);
  assert.deepEqual(connectionView({ ...facts, live: 'Live' }), quiet);
  assert.deepEqual(
    connectionView({ ...facts, state: { kind: 'sending' } }),
    quiet,
  );
  assert.equal(connectionView({ ...facts, online: false }).offline, true);
  assert.equal(connectionView({ ...facts, state: waiting }).offline, true);
});

await test('the drawer of an open note says the same as the sign', () => {
  const offline = { offline: true, line: offlineNoteLine };
  const note = { ...facts, live: 'Reconnecting' } as const;
  assert.deepEqual(connectionView({ ...note, online: false }), offline);
  assert.deepEqual(connectionView({ ...note, state: waiting }), offline);
  // The room of the note opens again, and sync still reaches the server.
  assert.deepEqual(connectionView(note), {
    offline: false,
    line: reconnectingNoteLine,
  });
});

await test('a problem takes the place of the sign', () => {
  assert.deepEqual(
    connectionView({
      online: false,
      state: waiting,
      live: 'Offline',
      needsAttention: true,
    }),
    quiet,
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
