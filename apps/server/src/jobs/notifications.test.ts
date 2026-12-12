import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  ChannelAdapter,
  Dispatch,
  NotificationWork,
  SendResult,
} from '@tidynotebook/core';
import { createNotificationChannelSeal } from '../auth/seal.ts';
import { setImmediate } from 'node:timers/promises';
import {
  createNotificationJobs,
  startNotificationJobs,
} from './notifications.ts';

await test('the sender opens the channel secret after dispatch and returns the adapter result under the claim', async () => {
  const seal = createNotificationChannelSeal('test only');
  const dispatch: Dispatch = {
    kind: 'test',
    publicConfig: { name: 'browser' },
    sealedConfig: seal.seal(JSON.stringify({ key: 'value' })),
    message: {
      title: 'Reminder',
      body: 'Due 14:00',
      url: '/task',
      tag: 'test',
      priority: 4,
    },
  };
  let selected: Dispatch | null = dispatch;
  let claimed: string | null = 'claim';
  const results: SendResult[] = [];
  const store: NotificationWork = {
    computeSchedules: async () => 0,
    planDueSchedules: async () => 0,
    claimDelivery: async () => claimed,
    beginDispatch: async () => selected,
    startReceiptResend: async () => assert.fail('Unexpected receipt resend.'),
    cancelReceiptResend: async () =>
      assert.fail('Unexpected resend cancellation.'),
    async recordDeliveryResult(token, result) {
      assert.equal(token, 'claim');
      results.push(result);
    },
  };
  const adapter: ChannelAdapter<AbortSignal> = {
    kind: 'test',
    capabilities: { badge: true, replaceByTag: true, priority: false },
    validate: () => ({ public: {}, secret: {} }),
    async send(message, config, signal) {
      assert.equal(signal.aborted, false);
      assert.deepEqual(message, dispatch.message);
      assert.deepEqual(config, {
        public: { name: 'browser' },
        secret: { key: 'value' },
      });
      return { kind: 'accepted' };
    },
  };
  const jobs = createNotificationJobs(store, [adapter], seal);
  assert.equal(await jobs.send(), true);
  assert.deepEqual(results.pop(), { kind: 'accepted' });
  selected = { ...dispatch, sealedConfig: 'invalid' };
  await jobs.send();
  assert.deepEqual(results.pop(), {
    kind: 'gone',
    reason: 'Enter the channel settings again.',
  });
  selected = { ...dispatch, kind: 'missing' };
  await jobs.send();
  assert.deepEqual(results.pop(), { kind: 'retry' });
  selected = dispatch;
  await createNotificationJobs(
    store,
    [
      {
        ...adapter,
        async send() {
          throw new Error();
        },
      },
    ],
    seal,
  ).send();
  assert.deepEqual(results.pop(), { kind: 'retry' });
  selected = null;
  assert.equal(await jobs.send(), true);
  claimed = null;
  assert.equal(await jobs.send(), false);
  assert.deepEqual(results, []);
});

await test('one 15 second cycle computes and plans before sending every due delivery', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const calls: string[] = [];
  let remaining = 80;
  const stop = startNotificationJobs(
    {
      async compute() {
        calls.push('compute');
        return 0;
      },
      async plan() {
        calls.push('plan');
        return 0;
      },
      async send() {
        calls.push('send');
        return remaining-- > 0;
      },
    },
    (job) => assert.fail(job),
    1,
  );
  await setImmediate();
  assert.deepEqual(calls, [
    'compute',
    'plan',
    ...Array.from({ length: 81 }, () => 'send'),
  ]);
  calls.length = 0;
  t.mock.timers.tick(14_999);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.deepEqual(calls, ['compute', 'plan', 'send']);
  await stop();
  t.mock.timers.tick(15_000);
  await setImmediate();
  assert.equal(calls.length, 3);
});

await test('a free sender takes newly planned work while another slot is stalled', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const slow = Promise.withResolvers<boolean>();
  let claimed = 0;
  let queued = 1;
  const stop = startNotificationJobs(
    {
      compute: async () => 0,
      plan: async () => 0,
      send: async () => {
        if (queued === 0) return false;
        queued--;
        return ++claimed === 1 ? slow.promise : true;
      },
    },
    (job) => assert.fail(job),
    2,
  );
  try {
    await setImmediate();
    assert.equal(claimed, 1);
    queued = 2;
    t.mock.timers.tick(15_000);
    await setImmediate();
    assert.equal(claimed, 3);
  } finally {
    slow.resolve(false);
    await stop();
  }
});
