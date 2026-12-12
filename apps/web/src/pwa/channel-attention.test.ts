import assert from 'node:assert/strict';
import test from 'node:test';
import type { NotificationChannel } from '@tidynotebook/api-client';
import {
  channelReach,
  channelSession,
  clearChannelAttention,
  remindersCanReach,
  setChannelAttention,
  startChannelRead,
} from './channel-attention.ts';

function channel(id: string): NotificationChannel {
  return {
    id,
    kind: 'webpush',
    name: id,
    enabled: true,
    showTaskName: true,
    revision: 1,
    publicConfig: {},
    lastSuccess: null,
    failureCount: 0,
    disabledReason: null,
  };
}

await test('reminders reach the account only through a working channel that is on', () => {
  assert.equal(remindersCanReach([]), false);
  assert.equal(
    remindersCanReach([{ enabled: false, disabledReason: null }]),
    false,
  );
  assert.equal(
    remindersCanReach([
      { enabled: true, disabledReason: 'The service refused the token.' },
    ]),
    false,
  );
  assert.equal(
    remindersCanReach([
      { enabled: false, disabledReason: null },
      { enabled: true, disabledReason: null },
    ]),
    true,
  );
});

await test('an older channel read does not replace a newer result', () => {
  clearChannelAttention();
  const first = startChannelRead();
  const second = startChannelRead();
  setChannelAttention('a', [], second);
  setChannelAttention('a', [channel('push')], first);
  assert.equal(channelReach('a'), false);
});

await test('a read from before the push renewal cannot count a revoked channel', () => {
  clearChannelAttention();
  const beforeRenewal = startChannelRead();
  const afterRenewal = startChannelRead();
  setChannelAttention('a', [], afterRenewal);
  setChannelAttention('a', [channel('revoked')], beforeRenewal);
  assert.equal(channelReach('a'), false);
});

await test('a new session of the same account starts with no channel result', () => {
  clearChannelAttention();
  setChannelAttention('a', []);
  assert.equal(channelReach('a'), false);
  const pending = startChannelRead();
  clearChannelAttention();
  assert.equal(channelReach('a'), null);
  setChannelAttention('a', [], pending);
  assert.equal(channelReach('a'), null);
  setChannelAttention('a', [channel('push')]);
  assert.equal(channelReach('a'), true);
});

await test('a channel action from an ended session does not reach the new session', () => {
  clearChannelAttention();
  const from = channelSession();
  clearChannelAttention();
  setChannelAttention('a', []);
  assert.equal(channelReach('a'), false);
  setChannelAttention('a', [channel('push')], startChannelRead(), from);
  assert.equal(channelReach('a'), false);
});
