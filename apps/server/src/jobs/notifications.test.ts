import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  ChannelAdapter,
  Dispatch,
  NotificationWork,
  SendResult,
} from '@notesapp/core';
import { createNotificationChannelSeal } from '../auth/seal.ts';
import { createNotificationJobs } from './notifications.ts';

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
  assert.deepEqual(results.pop(), {
    kind: 'refused',
    reason: 'This channel is unavailable.',
  });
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
