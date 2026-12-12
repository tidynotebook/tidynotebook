import assert from 'node:assert/strict';
import test from 'node:test';
import type { IngestTransport } from '@tidynotebook/api-client';
import {
  defaultAnalyticsPolicy,
  readAnalyticsPolicy,
} from '@tidynotebook/core';
import {
  browserRefusesTracking,
  createAnalyticsClient,
  silentAnalytics,
  type AnalyticsClientOptions,
} from './analytics.ts';

const firstPeriod = '7c0e1a52-5d8e-4f1e-9a43-0b6f2d1c9e01';
const secondPeriod = '0f9d4b37-2c6a-4b8e-8e15-6a3c7d2e4f10';

type Pushed = {
  readonly id: string;
  readonly at: string;
  readonly consent: string;
  readonly name: string;
  readonly properties: unknown;
};

function fakeTransport() {
  const pushed: Pushed[] = [];
  let stopped = false;
  let cleared = 0;
  const transport: IngestTransport<Pushed> = {
    push: (item) => {
      pushed.push(item);
    },
    flush: () => Promise.resolve(),
    flushWithBeacon: () => undefined,
    clear: () => {
      cleared += 1;
      pushed.length = 0;
    },
    stop: () => {
      stopped = true;
    },
    get stopped() {
      return stopped;
    },
  };
  return {
    transport,
    pushed,
    isStopped: () => stopped,
    clearCount: () => cleared,
  };
}

function client(overrides: Partial<AnalyticsClientOptions> = {}) {
  const fake = fakeTransport();
  const analytics = createAnalyticsClient({
    policy: defaultAnalyticsPolicy,
    accountAllows: true,
    consentPeriod: firstPeriod,
    signals: {},
    transport: fake.transport,
    newId: () => 'id-1',
    now: () => Date.parse('2026-12-08T10:00:00.000Z'),
    ...overrides,
  });
  return { analytics, ...fake };
}

await test('a client event goes to the transport', () => {
  const { analytics, pushed } = client();
  analytics.track('search.performed', { results: '2-10' });
  assert.deepEqual(pushed, [
    {
      id: 'id-1',
      at: '2026-12-08T10:00:00.000Z',
      consent: firstPeriod,
      name: 'search.performed',
      properties: { results: '2-10' },
    },
  ]);
});

await test('each gate stops every event', () => {
  for (const overrides of [
    { policy: null },
    { signals: { doNotTrack: '1' } },
    { signals: { globalPrivacyControl: true } },
  ] satisfies Partial<AnalyticsClientOptions>[]) {
    const { analytics } = client(overrides);
    assert.equal(analytics, silentAnalytics);
  }
});

await test('the current choice of the account gates each event', () => {
  const { analytics, pushed, clearCount } = client({ accountAllows: false });
  analytics.track('search.performed', { results: '0' });
  assert.deepEqual(pushed, []);
  analytics.setAccountAllows(true);
  analytics.track('search.performed', { results: '1' });
  assert.equal(pushed.length, 1);
  // An account that turns analytics off drops what waits and sends nothing.
  analytics.setAccountAllows(false);
  assert.equal(clearCount(), 1);
  analytics.track('search.performed', { results: '2-10' });
  assert.deepEqual(pushed, []);
});

await test('each event carries the consent period, and a new period drops what waits', () => {
  const { analytics, pushed, clearCount } = client();
  analytics.track('search.performed', { results: '0' });
  analytics.setAccountAllows(true, firstPeriod);
  assert.equal(clearCount(), 0);
  assert.equal(pushed[0]?.consent, firstPeriod);
  analytics.setAccountAllows(true, secondPeriod);
  assert.equal(clearCount(), 1);
  analytics.track('search.performed', { results: '1' });
  assert.deepEqual(
    pushed.map((event) => event.consent),
    [secondPeriod],
  );
});

await test('the default id works where crypto.randomUUID is missing', () => {
  const original = Object.getOwnPropertyDescriptor(
    globalThis.crypto,
    'randomUUID',
  );
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: undefined,
    configurable: true,
  });
  try {
    const fake = fakeTransport();
    createAnalyticsClient({
      policy: defaultAnalyticsPolicy,
      accountAllows: true,
      consentPeriod: firstPeriod,
      signals: {},
      transport: fake.transport,
    }).track('search.performed', { results: '0' });
    assert.match(
      fake.pushed[0]?.id ?? '',
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  } finally {
    if (original === undefined)
      Reflect.deleteProperty(globalThis.crypto, 'randomUUID');
    else Object.defineProperty(globalThis.crypto, 'randomUUID', original);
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
