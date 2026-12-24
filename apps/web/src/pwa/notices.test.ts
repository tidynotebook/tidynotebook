/**
 * Checks of the notices of two tabs of one account, over one fake channel,
 * one lease row, fake streams and one driven clock.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { LeaseStore, NoticeHandlers, Schedule } from '@tidynotebook/sync';
import {
  createNoticeCoordinator,
  interestTtlMs,
  unansweredRetryMs,
} from '@tidynotebook/sync';
import {
  interestChannelName,
  leaseTtlMs,
  pollIntervalMs,
  readTabMessage,
  startTabNotices,
  suspendMs,
  type TabChannel,
  type TabNotices,
} from './notices.ts';

const account = '00000000-0000-4000-8000-0000000000a1';
const otherAccount = '00000000-0000-4000-8000-0000000000a2';
const w1 = '00000000-0000-4000-8000-0000000000b1';
const w2 = '00000000-0000-4000-8000-0000000000b2';

async function settle(): Promise<void> {
  for (let turn = 0; turn < 16; turn += 1) await Promise.resolve();
}

/** One clock, one lease row, one channel bus, and one stream per tab. */
class World {
  now = 0;
  readonly frozen = new Set<string>();
  readonly timers: { at: number; run: () => void; live: boolean }[] = [];
  owner: string | null = null;
  expiresAt = 0;
  provable = false;
  /** The pages whose lock the browser holds. */
  readonly open = new Set<string>();
  failStreamLoad = false;
  streamLoadFailures = 0;
  readonly buses = new Map<string, Set<(message: unknown) => void>>();
  readonly streams = new Map<
    string,
    { handlers: NoticeHandlers; sent: unknown[] }
  >();

  readonly schedule: Schedule = (ms, run) => {
    const entry = { at: this.now + ms, run, live: true };
    this.timers.push(entry);
    return () => {
      entry.live = false;
    };
  };

  readonly store: LeaseStore = {
    acquireLease: (ownerId, expiresAt, options) => {
      if (
        this.owner !== null &&
        this.owner !== ownerId &&
        this.expiresAt > this.now &&
        options?.from?.expiresAt !== this.expiresAt
      )
        return Promise.resolve(false);
      this.owner = ownerId;
      this.expiresAt = expiresAt;
      this.provable = options?.provable ?? false;
      return Promise.resolve(true);
    },
    releaseLease: (ownerId) => {
      if (this.owner === ownerId) this.owner = null;
      return Promise.resolve();
    },
    readLeaseState: () =>
      Promise.resolve(
        this.owner === null
          ? null
          : {
              ownerId: this.owner,
              expiresAt: this.expiresAt,
              provable: this.provable,
            },
      ),
  };

  channel(name: string, own: (message: unknown) => void): TabChannel {
    const listeners = this.buses.get(name) ?? new Set();
    this.buses.set(name, listeners);
    let mine: ((message: unknown) => void) | null = null;
    let closed = false;
    return {
      post: (message) => {
        assert.equal(closed, false, 'the channel is open');
        // A channel does not echo to its own sender.
        for (const listener of [...listeners])
          if (listener !== mine) listener(structuredClone(message));
        own(message);
      },
      onMessage: (listener) => {
        mine = listener;
        listeners.add(listener);
      },
      close: () => {
        closed = true;
        if (mine !== null) listeners.delete(mine);
      },
    };
  }

  tab(tabId: string, accountId = account): TabNotices {
    this.open.add(tabId);
    return startTabNotices({
      store: this.store,
      accountId,
      tabId,
      isOpen: (id) => Promise.resolve(this.open.has(id)),
      channel: (name) => this.channel(name, () => {}),
      loadStream: async () => {
        if (this.failStreamLoad)
          throw new Error('The stream module did not load.');
        return (accountId, tabId, listeners) =>
          createNoticeCoordinator(accountId, {
            ...listeners,
            offered: () => Promise.resolve(true),
            encode: (generation, workspaceIds) =>
              JSON.stringify({ kind: 'subscribe', generation, workspaceIds }),
            open: (handlers) => {
              const sent: unknown[] = [];
              this.streams.set(tabId, { handlers, sent });
              return {
                send: (text) => {
                  sent.push(JSON.parse(text));
                },
                close: () => {
                  this.streams.delete(tabId);
                },
              };
            },
          });
      },
      streamLoadFailed: () => {
        this.streamLoadFailures += 1;
      },
      // A frozen tab runs no timer, as a tab that the browser froze.
      schedule: (ms, run) =>
        this.schedule(ms, () => {
          if (!this.frozen.has(tabId)) run();
        }),
      clock: () => this.now,
      random: () => 0.5,
    });
  }

  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      await settle();
      const next = this.timers
        .filter((entry) => entry.live && entry.at <= end)
        .sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      next.live = false;
      this.now = next.at;
      next.run();
    }
    this.now = end;
    await settle();
  }

  /** Answers ready and accepts the last set of a tab's stream. */
  accept(tabId: string, liveNotes = false): unknown {
    const stream = this.streams.get(tabId);
    assert.ok(stream !== undefined, `the stream of ${tabId} is open`);
    stream.handlers.onOpen();
    stream.handlers.onMessage({ kind: 'ready', accountId: account, liveNotes });
    const last = stream.sent.at(-1);
    assert.ok(last !== null && typeof last === 'object');
    const members: Record<string, unknown> = Object.fromEntries(
      Object.entries(last),
    );
    const generation = members.generation;
    assert.equal(typeof generation, 'number');
    stream.handlers.onMessage({
      kind: 'subscribed',
      generation: Number(generation),
    });
    return last;
  }
}

await test('a failed stream load leaves HTTP polling active and retries later', async () => {
  const world = new World();
  world.failStreamLoad = true;
  const tab = world.tab('tab-a');
  tab.open(w1);
  await world.advance(0);
  assert.equal(world.streamLoadFailures, 1);
  assert.equal(world.streams.size, 0);
  assert.equal(await tab.gate.hold(), true);
  assert.equal(tab.interval(), pollIntervalMs);

  world.failStreamLoad = false;
  await world.advance(unansweredRetryMs);
  assert.deepEqual(world.accept('tab-a'), {
    kind: 'subscribe',
    generation: 1,
    workspaceIds: [w1],
  });
  await tab.stop();
});

await test('a tab closes its live stream before async lease cleanup', async () => {
  const world = new World();
  const tab = world.tab('tab-a');
  await world.advance(0);
  world.accept('tab-a', true);

  const stopped = tab.stop();
  assert.equal(world.streams.size, 0);
  await stopped;
  assert.equal(world.owner, null);
});

await test('the lease tab serves the open workspace of another tab', async () => {
  const world = new World();
  const a = world.tab('tab-a');
  await world.advance(0);
  a.open(w1);
  const b = world.tab('tab-b');
  b.open(w2);
  await world.advance(0);
  assert.equal(await a.gate.hold(), true);
  assert.equal(await b.gate.hold(), false);
  assert.deepEqual(a.served(), [w2]);
  assert.deepEqual(b.served(), []);
  assert.deepEqual(world.accept('tab-a'), {
    kind: 'subscribe',
    generation: 1,
    workspaceIds: [w1, w2],
  });
  assert.deepEqual(world.accept('tab-b'), {
    kind: 'subscribe',
    generation: 1,
    workspaceIds: [w2],
  });
  await a.stop();
  await b.stop();
});

await test('a notice wakes the engine of its workspace in the lease tab', async () => {
  const world = new World();
  const a = world.tab('tab-a');
  await world.advance(0);
  a.open(w1);
  const woken: string[] = [];
  a.register(w1, () => woken.push(w1));
  a.register(w2, () => woken.push(w2));
  world.accept('tab-a');
  woken.length = 0;
  world.streams
    .get('tab-a')
    ?.handlers.onMessage({ kind: 'changed', generation: 1, workspaceId: w1 });
  assert.deepEqual(woken, [w1]);
  assert.ok(a.interval() >= 240_000, 'an accepted set reads less often');
  await a.stop();
});

await test('a change of the account reaches every tab of the account', async () => {
  // A tab without an accepted subscription also hears the account change.
  const world = new World();
  const a = world.tab('tab-a');
  a.open(w1);
  await world.advance(0);
  const b = world.tab('tab-b');
  await world.advance(0);
  const heard: string[] = [];
  const stopA = a.onAccountChanged(() => heard.push('tab-a'));
  b.onAccountChanged(() => heard.push('tab-b'));
  world.accept('tab-a');
  world.streams.get('tab-a')?.handlers.onMessage({ kind: 'account' });
  assert.deepEqual(heard.sort(), ['tab-a', 'tab-b']);
  stopA();
  world.streams.get('tab-a')?.handlers.onMessage({ kind: 'account' });
  assert.deepEqual(heard.sort(), ['tab-a', 'tab-b', 'tab-b']);
  await a.stop();
  await b.stop();
});

await test('a consent that one tab reads reaches every other tab', async () => {
  const world = new World();
  const a = world.tab('tab-a');
  await world.advance(0);
  const b = world.tab('tab-b');
  await world.advance(0);
  const heard: string[] = [];
  a.onAccountChanged(() => heard.push('tab-a'));
  b.onAccountChanged(() => heard.push('tab-b'));
  // No stream reports a consent, so a tab with a healthy stream hears it too.
  world.accept('tab-a');
  world.accept('tab-b');
  a.consentChanged();
  assert.deepEqual(heard, ['tab-b']);
  b.consentChanged();
  assert.deepEqual(heard, ['tab-b', 'tab-a']);
  await a.stop();
  a.consentChanged();
  assert.deepEqual(heard, ['tab-b', 'tab-a']);
  await b.stop();
});

await test('a tab that leaves or goes silent leaves the set', async () => {
  const world = new World();
  const a = world.tab('tab-a');
  a.open(w1);
  await world.advance(0);
  const b = world.tab('tab-b');
  b.open(w2);
  await world.advance(0);
  assert.deepEqual(a.served(), [w2]);
  await b.stop();
  assert.deepEqual(a.served(), []);

  const c = world.tab('tab-c');
  c.open(w2);
  await world.advance(0);
  assert.deepEqual(a.served(), [w2]);
  // The tab freezes: its timers stop, so its interest is no longer renewed.
  world.frozen.add('tab-c');
  await world.advance(interestTtlMs - 1);
  assert.deepEqual(a.served(), [w2]);
  await world.advance(interestTtlMs);
  assert.deepEqual(a.served(), []);
  await a.stop();
  await c.stop();
});

await test('a second tab keeps its own stream and takes the lease when the first stops', async () => {
  const world = new World();
  const a = world.tab('tab-a');
  a.open(w1);
  await world.advance(0);
  const b = world.tab('tab-b');
  b.open(w2);
  await world.advance(0);
  assert.equal(world.streams.has('tab-a'), true);
  const followerStream = world.streams.get('tab-b');
  assert.ok(followerStream);
  await a.stop();
  assert.equal(world.owner, null);
  assert.equal(world.streams.has('tab-a'), false);
  await world.advance(Math.floor(leaseTtlMs / 3));
  assert.equal(await b.gate.hold(), true);
  assert.equal(world.streams.get('tab-b'), followerStream);
  await b.stop();
});

await test('two accounts share no channel', async () => {
  assert.notEqual(
    interestChannelName(account),
    interestChannelName('00000000-0000-4000-8000-0000000000a2'),
  );
  const world = new World();
  const a = world.tab('tab-a');
  await world.advance(0);
  const other = world.tab('tab-x', '00000000-0000-4000-8000-0000000000a2');
  other.open(w2);
  await world.advance(0);
  assert.deepEqual(a.served(), []);
  await a.stop();
  await other.stop();
});

await test('a message of the channel is read only in its shape', () => {
  assert.deepEqual(readTabMessage({ kind: 'bye', tabId: 't' }), {
    kind: 'bye',
    tabId: 't',
  });
  assert.deepEqual(
    readTabMessage({ kind: 'interest', tabId: 't', workspaceId: null }),
    { kind: 'interest', tabId: 't', workspaceId: null },
  );
  assert.deepEqual(
    readTabMessage({ kind: 'pull', tabId: 't', workspaceId: w1 }),
    { kind: 'pull', tabId: 't', workspaceId: w1 },
  );
  for (const value of [
    { kind: 'pull', tabId: 't', workspaceId: null },
    { kind: 'pull', tabId: 't', workspaceId: '' },
    null,
    'bye',
    { kind: 'bye' },
    { kind: 'bye', tabId: '' },
    { kind: 'interest', tabId: 't', workspaceId: 7 },
    { kind: 'shout', tabId: 't' },
  ])
    assert.equal(readTabMessage(value), null, JSON.stringify(value));
});

await test('a follower asks the lease tab for a pass of its workspace', async () => {
  const world = new World();
  const a = world.tab('tab-a');
  a.open(w1);
  await world.advance(0);
  const b = world.tab('tab-b');
  await world.advance(0);
  assert.equal(await a.gate.hold(), true);
  assert.equal(await b.gate.hold(), false);
  const leaderWakes: string[] = [];
  const followerWakes: string[] = [];
  a.register(w1, () => leaderWakes.push(w1));
  a.register(w2, () => leaderWakes.push(w2));
  b.register(w1, () => followerWakes.push(w1));
  b.requestPull(w1);
  assert.deepEqual(leaderWakes, [w1]);
  assert.deepEqual(followerWakes, []);
  a.requestPull(w2);
  assert.deepEqual(leaderWakes, [w1, w2]);
  await a.stop();
  await b.stop();
});

await test('a tab whose session serves no longer gives the lease back', async () => {
  const world = new World();
  const a = world.tab('tab-a');
  a.open(w1);
  await world.advance(0);
  const b = world.tab('tab-b');
  b.open(w1);
  await world.advance(0);
  assert.equal(await a.gate.hold(), true);
  // The session of tab A now serves another account, so it cannot send, and
  // it must not keep the other tab from sending either.
  await a.suspend();
  assert.equal(await a.gate.hold(), false);
  assert.equal(world.streams.has('tab-a'), false);
  await world.advance(Math.floor(leaseTtlMs / 3));
  assert.equal(await b.gate.hold(), true);
  // A suspended tab asks again later, and finds the lease taken.
  await world.advance(suspendMs);
  assert.equal(await a.gate.hold(), false);
  assert.equal(await b.gate.hold(), true);
  // With the other tab gone, the later check takes the lease back.
  await b.stop();
  await a.suspend();
  await world.advance(suspendMs);
  assert.equal(await a.gate.hold(), true);
  await a.stop();
});

await test('a page with no shell and no queued work leaves the lease free', async () => {
  const world = new World();
  const page = world.tab('tab-page');
  await world.advance(leaseTtlMs);
  assert.equal(world.owner, null);
  const app = world.tab('tab-app', otherAccount);
  app.open(w2);
  await settle();
  assert.equal(await app.gate.hold(), true);
  await page.stop();
  await app.stop();
});

await test('a page with no shell takes the lease only while it has work', async () => {
  const world = new World();
  const page = world.tab('tab-page');
  page.queued([w1]);
  await settle();
  assert.equal(await page.gate.hold(), true);
  const app = world.tab('tab-app');
  app.open(w2);
  await settle();
  assert.deepEqual(page.served(), [w2]);
  // It keeps the lease while another tab needs its engine.
  page.queued([]);
  await world.advance(leaseTtlMs);
  assert.equal(await page.gate.hold(), true);
  await app.stop();
  await world.advance(leaseTtlMs);
  assert.equal(world.owner, null);
  await page.stop();
});

await test('a suspended page waits, and a shell asks for the lease at once', async () => {
  const world = new World();
  const tab = world.tab('tab-a');
  tab.queued([w1]);
  await settle();
  const before = world.timers.filter((entry) => entry.live).length;
  void tab.suspend();
  await tab.suspend();
  // The renewal timer went, and the two calls left one timer for the return.
  assert.equal(world.timers.filter((entry) => entry.live).length, before);
  tab.queued([w1, w2]);
  await settle();
  assert.equal(await tab.gate.hold(), false);
  tab.open(w1);
  await settle();
  assert.equal(await tab.gate.hold(), true);
  assert.equal(world.streams.has('tab-a'), true);
  await tab.stop();
  await world.advance(suspendMs);
  assert.equal(world.owner, null);
});

await test('a tab takes the lease soon after the goodbye of a page that ended', async () => {
  const world = new World();
  const first = world.tab('tab-a');
  first.open(w1);
  await settle();
  const second = world.tab('tab-b');
  second.open(w1);
  await world.advance(1_000);
  assert.equal(world.owner, 'tab-a');
  // The page said goodbye and ended before its store gave the lease back.
  world.frozen.add('tab-a');
  world.open.delete('tab-a');
  world
    .channel(interestChannelName(account), () => {})
    .post({ kind: 'bye', tabId: 'tab-a' });
  await world.advance(3_000);
  assert.equal(world.owner, 'tab-b');
  assert.equal(await second.gate.hold(), true);
  assert.equal(await first.gate.hold(), false);
  await second.stop();
});
