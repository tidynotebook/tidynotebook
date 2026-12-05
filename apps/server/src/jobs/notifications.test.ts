import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  ChannelAdapter,
  Dispatch,
  NotificationWork,
  SendResult,
} from '@notesapp/core';
import { createLogger, createMemorySink } from '@notesapp/logging';
import { createNotificationChannelSeal } from '../auth/seal.ts';
import { setImmediate } from 'node:timers/promises';
import {
  createNotificationJobs,
  startNotificationJobs,
} from './notifications.ts';

await test('the sender opens the channel secret, records the result and logs only Web Push metadata', async (t) => {
  const time = '2026-12-05T05:30:01.000Z';
  const now = Date.parse(time);
  t.mock.timers.enable({ apis: ['Date'], now });
  const { sink, records } = createMemorySink();
  const logger = createLogger(sink);
  const seal = createNotificationChannelSeal('test only');
  const dispatch: Dispatch = {
    kind: 'webpush',
    deliveryId: 'delivery',
    publicConfig: { name: 'browser' },
    sealedConfig: seal.seal(JSON.stringify({ key: 'value' })),
    message: {
      title: 'Reminder',
      body: 'Due 14:00',
      url: '/task',
      tag: 'test',
      priority: 4,
      timestamp: now - 1_000,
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
    async recordDeliveryResult(token, result) {
      assert.equal(token, 'claim');
      results.push(result);
    },
  };
  const adapter: ChannelAdapter<AbortSignal> = {
    kind: 'webpush',
    capabilities: { badge: true, replaceByTag: true, priority: false },
    validate: () => ({ public: {}, secret: {} }),
    async send(message, config, signal) {
      assert.equal(signal.aborted, false);
      assert.deepEqual(message, dispatch.message);
      assert.deepEqual(config, {
        public: { name: 'browser' },
        secret: { key: 'value' },
      });
      return { kind: 'accepted', statusCode: 201 };
    },
  };
  const jobs = createNotificationJobs(store, [adapter], seal, logger);
  assert.equal(await jobs.send(), true);
  assert.deepEqual(results.pop(), { kind: 'accepted', statusCode: 201 });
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
    logger,
  ).send();
  assert.deepEqual(results.pop(), { kind: 'retry' });
  selected = null;
  assert.equal(await jobs.send(), true);
  claimed = null;
  assert.equal(await jobs.send(), false);
  assert.deepEqual(results, []);
  const attempt = {
    event: 'notification.webpush_attempted',
    level: 'info',
    time,
    deliveryId: dispatch.deliveryId,
    scheduledAtMs: dispatch.message.timestamp,
    startedAtMs: now,
  };
  assert.deepEqual(records, [
    { ...attempt, statusCode: 201, outcome: 'accepted' },
    { ...attempt, statusCode: null, outcome: 'retry' },
  ]);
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
