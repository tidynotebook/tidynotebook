import assert from 'node:assert/strict';
import test from 'node:test';
import type { HostedPlanView } from '@tidynotebook/api-client';
import { storagePressure } from './hosted-plan.ts';
import { observeHostedPlan, priceUsd } from './plan-billing.ts';

const pending: HostedPlanView = {
  plan: null,
  storage: { usedBytes: 0, limitBytes: 250_000_000 },
  textBytes: 0,
  ownedWorkspaces: 0,
  controls: {
    revision: 1,
    standing: 'active',
    removalAt: null,
    limitBytes: 250_000_000,
    textLimitBytes: 25_000_000,
    publishedTransferLimitBytes: null,
    downloadLimitBytes: 1_000_000_000,
    memberLimit: null,
    features: { teams: false, collaboration: false },
    trialEndsAt: null,
    trialState: 'none',
  },
  month: {
    month: '2026-12',
    endsAt: '2027-01-01T00:00:00.000Z',
    publishedTransferBytes: 0,
    downloadBytes: 0,
    publishedPagesClosed: false,
    downloadsPaused: false,
    uploadsPaused: false,
    imagesPaused: false,
  },
  seats: null,
};

await test('a missing plan appears automatically when Billing delivers it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const free = {
    ...pending,
    plan: { id: 'free', state: 'active', actions: ['upgrade'] },
  } satisfies HostedPlanView;
  let answer = pending;
  const receive = t.mock.fn();
  const read = t.mock.fn(() => Promise.resolve(answer));
  const stop = observeHostedPlan(read, receive, true);
  try {
    await new Promise((settled) => setImmediate(settled));
    assert.deepEqual(receive.mock.calls[0]?.arguments, [
      { view: pending, settingUp: true },
    ]);
    answer = free;
    t.mock.timers.tick(1000);
    await new Promise((settled) => setImmediate(settled));
    assert.deepEqual(receive.mock.calls[1]?.arguments, [
      { view: free, settingUp: false },
    ]);
    t.mock.timers.tick(6000);
    assert.equal(read.mock.callCount(), 2);
  } finally {
    stop();
  }
});

await test('plan setup stops after six seconds even when a request stalls', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const receive = t.mock.fn();
  let active: AbortSignal | undefined;
  const read = t.mock.fn((signal: AbortSignal) => {
    if (active === undefined) {
      active = signal;
      return Promise.resolve(pending);
    }
    return new Promise<HostedPlanView | null>((resolve) => {
      signal.addEventListener('abort', () => resolve(null), { once: true });
    });
  });
  const stop = observeHostedPlan(read, receive, true);
  try {
    await new Promise((settled) => setImmediate(settled));
    t.mock.timers.tick(1000);
    t.mock.timers.tick(4999);
    assert.equal(receive.mock.callCount(), 1);
    t.mock.timers.tick(1);
    await new Promise((settled) => setImmediate(settled));
    assert.equal(active?.aborted, true);
    assert.equal(read.mock.callCount(), 2);
    assert.deepEqual(receive.mock.calls[1]?.arguments, [
      { view: pending, settingUp: false },
    ]);
    assert.equal(receive.mock.callCount(), 2);
  } finally {
    stop();
  }
});

await test('a failed plan request uses the error state without polling', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const read = t.mock.fn(() => Promise.reject(new Error('Unavailable')));
  const receive = t.mock.fn();
  const stop = observeHostedPlan(read, receive, true);
  try {
    await new Promise((settled) => setImmediate(settled));
    t.mock.timers.tick(6000);
    assert.equal(read.mock.callCount(), 1);
    assert.deepEqual(receive.mock.calls[0]?.arguments, [
      { view: null, settingUp: false },
    ]);
  } finally {
    stop();
  }
});

await test('prices display dollars from the catalog amount in cents', () => {
  assert.equal(priceUsd(1000), '$10');
  assert.equal(priceUsd(550), '$5.50');
});

await test('the storage notice has one threshold and stops at the limit', () => {
  const limitBytes = 250_000_000;
  assert.equal(
    storagePressure({ limitBytes, usedBytes: 199_999_999 }),
    'below',
  );
  assert.equal(storagePressure({ limitBytes, usedBytes: 200_000_000 }), 'near');
  assert.equal(storagePressure({ limitBytes, usedBytes: 249_999_999 }), 'near');
  assert.equal(storagePressure({ limitBytes, usedBytes: 250_000_000 }), 'full');
  assert.equal(storagePressure({ limitBytes: 0, usedBytes: 0 }), 'below');
});
