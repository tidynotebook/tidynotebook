import assert from 'node:assert/strict';
import test from 'node:test';
import type { IngestTransport } from '@notesapp/api-client';
import { defaultAnalyticsPolicy, readAnalyticsPolicy } from '@notesapp/core';
import {
  browserRefusesTracking,
  createAnalyticsClient,
  silentAnalytics,
  type AnalyticsClientOptions,
} from './analytics.ts';

type Pushed = {
  readonly id: string;
  readonly name: string;
  readonly properties: unknown;
};

function fakeTransport() {
  const pushed: Pushed[] = [];
  let stopped = false;
  const transport: IngestTransport<Pushed> = {
    push: (item) => {
      pushed.push(item);
    },
    flush: () => Promise.resolve(),
    flushWithBeacon: () => undefined,
    stop: () => {
      stopped = true;
    },
    get stopped() {
      return stopped;
    },
  };
  return { transport, pushed, isStopped: () => stopped };
}

function client(overrides: Partial<AnalyticsClientOptions> = {}) {
  const fake = fakeTransport();
  const analytics = createAnalyticsClient({
    policy: defaultAnalyticsPolicy,
    accountAllows: true,
    signals: {},
    transport: fake.transport,
    newId: () => 'id-1',
    ...overrides,
  });
  return { analytics, ...fake };
}

await test('a client event goes to the transport', () => {
  const { analytics, pushed } = client();
  analytics.track('search.performed', { results: '2-10' });
  assert.deepEqual(pushed, [
    { id: 'id-1', name: 'search.performed', properties: { results: '2-10' } },
  ]);
});

await test('each gate stops every event', () => {
  for (const overrides of [
    { policy: null },
    { accountAllows: false },
    { signals: { doNotTrack: '1' } },
    { signals: { globalPrivacyControl: true } },
  ] satisfies Partial<AnalyticsClientOptions>[]) {
    const { analytics } = client(overrides);
    assert.equal(analytics, silentAnalytics);
  }
});

await test('the policy of the server drops a disabled or low priority event', () => {
  const disabled = client({
    policy: { minPriority: 'p3', disabledEvents: ['search.performed'] },
  });
  disabled.analytics.track('search.performed', { results: '0' });
  assert.deepEqual(disabled.pushed, []);
  const strict = client({
    policy: { minPriority: 'p0', disabledEvents: [] },
  });
  strict.analytics.track('search.performed', { results: '0' });
  assert.deepEqual(strict.pushed, []);
});

await test('stop ends the transport and later events', () => {
  const { analytics, pushed, isStopped } = client();
  analytics.stop();
  analytics.track('search.performed', { results: '1' });
  assert.equal(isStopped(), true);
  assert.deepEqual(pushed, []);
});

await test('the browser signals are read as the specifications state', () => {
  assert.equal(browserRefusesTracking({}), false);
  assert.equal(browserRefusesTracking({ doNotTrack: '0' }), false);
  assert.equal(browserRefusesTracking({ doNotTrack: '1' }), true);
  assert.equal(browserRefusesTracking({ globalPrivacyControl: true }), true);
});

await test('the stated policy is read, and an unknown event name is left out', () => {
  assert.equal(readAnalyticsPolicy(null), null);
  assert.equal(readAnalyticsPolicy({ minPriority: 'p9' }), null);
  assert.deepEqual(
    readAnalyticsPolicy({
      minPriority: 'p1',
      disabledEvents: ['search.performed', 'future.event'],
    }),
    { minPriority: 'p1', disabledEvents: ['search.performed'] },
  );
});
