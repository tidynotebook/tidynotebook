import assert from 'node:assert/strict';
import test from 'node:test';
// Generated runtime imports name build files, so test this owned build entry.
import {
  createIngestTransport,
  flushWhenHidden,
  readIngestAnswer,
  type DropReason,
  type IngestBatch,
  type IngestTransportOptions,
  type PageVisibility,
  type SendOutcome,
} from '../dist/ingest.js';

type Item = {
  readonly id: string;
  readonly at: string;
  readonly consent: string;
  readonly name: string;
  readonly properties: Record<string, string>;
};

const item = (index: number): Item => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  at: '2026-12-08T10:00:00.000Z',
  consent: '7c0e1a52-5d8e-4f1e-9a43-0b6f2d1c9e01',
  name: 'search.performed',
  properties: { results: String(index) },
});

function harness(
  outcomes: SendOutcome[] = [],
  overrides: Partial<IngestTransportOptions<Item>> = {},
) {
  const sent: IngestBatch[] = [];
  const beacons: IngestBatch[] = [];
  const drops: [DropReason, number][] = [];
  const timers: { run: () => void; ms: number }[] = [];
  let time = 0;
  const transport = createIngestTransport<Item>({
    toBatch: (items) => ({ kind: 'analytics', events: [...items] }),
    send: (batch) => {
      sent.push(batch);
      return Promise.resolve(outcomes.shift() ?? { kind: 'sent' });
    },
    beacon: (batch) => {
      beacons.push(batch);
      return true;
    },
    now: () => time,
    schedule: (run, ms) => {
      const timer = { run, ms };
      timers.push(timer);
      return () => {
        timers.splice(timers.indexOf(timer), 1);
      };
    },
    onDrop: (reason, count) => drops.push([reason, count]),
    ...overrides,
  });
  return {
    transport,
    sent,
    beacons,
    drops,
    timers,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

await test('items wait for the timer and go as one batch', async () => {
  const { transport, sent, timers } = harness();
  transport.push(item(1));
  transport.push(item(2));
  assert.equal(sent.length, 0);
  assert.equal(timers.length, 1);
  assert.equal(timers[0]?.ms, 10_000);
  await transport.flush();
  assert.deepEqual(sent, [{ kind: 'analytics', events: [item(1), item(2)] }]);
});

await test('a full batch goes at once, and a batch holds at most fifty items', async () => {
  const { transport, sent } = harness();
  for (let index = 0; index < 120; index += 1) transport.push(item(index));
  await transport.flush();
  assert.deepEqual(
    sent.map((batch) => batch.events.length),
    [50, 50, 20],
  );
});

await test('a batch stays under the byte bound, and an item too large is dropped', async () => {
  const { transport, sent, drops } = harness([], { maxBytes: 260 });
  transport.push({
    ...item(99),
    id: 'big',
    properties: { results: 'z'.repeat(300) },
  });
  for (let index = 0; index < 6; index += 1) transport.push(item(index));
  await transport.flush();
  assert.deepEqual(drops, [['too_large', 1]]);
  assert.ok(sent.every((batch) => JSON.stringify(batch).length <= 260));
  assert.equal(
    sent.reduce((total, batch) => total + batch.events.length, 0),
    6,
  );
});

await test('the queue is bounded', () => {
  const { transport, drops } = harness([], { maxQueue: 2, maxItems: 10 });
  for (let index = 0; index < 4; index += 1) transport.push(item(index));
  assert.deepEqual(drops, [
    ['queue_full', 1],
    ['queue_full', 1],
  ]);
});

await test('a failed batch waits, goes again, and is dropped after three tries', async () => {
  const retry: SendOutcome = { kind: 'retry', waitMs: null };
  const { transport, sent, drops, advance } = harness([retry, retry, retry]);
  transport.push(item(1));
  await transport.flush();
  await transport.flush();
  assert.equal(sent.length, 1, 'a paused transport sends nothing');
  advance(20_000);
  await transport.flush();
  advance(40_000);
  await transport.flush();
  assert.equal(sent.length, 3);
  assert.deepEqual(drops, [['failed', 1]]);
});

await test('a 429 waits as long as the server asks', async () => {
  const { transport, sent, advance, timers } = harness([
    { kind: 'retry', waitMs: 90_000 },
  ]);
  transport.push(item(1));
  await transport.flush();
  assert.equal(timers.at(-1)?.ms, 90_000);
  advance(89_000);
  await transport.flush();
  assert.equal(sent.length, 1);
  advance(1_000);
  await transport.flush();
  assert.equal(sent.length, 2);
});

await test('a refused batch is dropped and the next one goes', async () => {
  const { transport, sent, drops } = harness([{ kind: 'refused' }], {
    maxItems: 1,
  });
  transport.push(item(1));
  transport.push(item(2));
  await transport.flush();
  assert.equal(sent.length, 2);
  assert.deepEqual(drops, [['refused', 1]]);
});

await test('a kind that is off stops the transport', async () => {
  const { transport, sent, drops } = harness([{ kind: 'off' }], {
    maxItems: 1,
  });
  transport.push(item(1));
  transport.push(item(2));
  await transport.flush();
  assert.equal(transport.stopped, true);
  assert.deepEqual(drops, [['off', 2]]);
  transport.push(item(3));
  await transport.flush();
  assert.equal(sent.length, 1);
});

await test('a hidden page sends the rest as beacons', () => {
  const { transport, beacons, timers } = harness([], { maxItems: 2 });
  const watch: { listener: (() => void) | null } = { listener: null };
  const page: {
    visibilityState: DocumentVisibilityState;
  } & Omit<PageVisibility, 'visibilityState'> = {
    visibilityState: 'visible',
    addEventListener: (_type, value) => {
      watch.listener = value;
    },
    removeEventListener: () => {
      watch.listener = null;
    },
  };
  const unwatch = flushWhenHidden(transport, page);
  transport.push(item(1));
  watch.listener?.();
  assert.equal(beacons.length, 0);
  page.visibilityState = 'hidden';
  watch.listener?.();
  assert.deepEqual(beacons, [{ kind: 'analytics', events: [item(1)] }]);
  assert.equal(timers.length, 0);
  unwatch();
  assert.equal(watch.listener, null);
});

await test('items that the browser did not take as a beacon stay queued', async () => {
  const { transport, sent } = harness([], { beacon: () => false });
  transport.push(item(1));
  transport.flushWithBeacon();
  await transport.flush();
  assert.equal(sent.length, 1);
});

await test('a hidden page sends no beacon while the server asks to wait', async () => {
  const { transport, sent, beacons, advance } = harness([
    { kind: 'retry', waitMs: 60_000 },
  ]);
  transport.push(item(1));
  await transport.flush();
  transport.push(item(2));
  transport.flushWithBeacon();
  assert.deepEqual(beacons, []);
  advance(60_000);
  // After the wait, the failed batch goes alone first, then the new item.
  transport.flushWithBeacon();
  assert.equal(sent.length, 1);
  assert.deepEqual(beacons, [
    { kind: 'analytics', events: [item(1)] },
    { kind: 'analytics', events: [item(2)] },
  ]);
});

await test('a batch that is sending keeps its place, and a retry goes alone', async () => {
  let answer: ((outcome: SendOutcome) => void) | undefined;
  const sent: IngestBatch[] = [];
  const { transport, drops, advance } = harness([], {
    maxQueue: 2,
    maxItems: 2,
    send: (batch) => {
      sent.push(batch);
      if (sent.length > 1) return Promise.resolve({ kind: 'sent' });
      return new Promise((resolve) => {
        answer = resolve;
      });
    },
  });
  transport.push(item(1));
  transport.push(item(2));
  const first = transport.flush();
  await Promise.resolve();
  // The two items are sending, so the queue is full.
  transport.push(item(3));
  assert.deepEqual(drops, [['queue_full', 1]]);
  answer?.({ kind: 'retry', waitMs: 1_000 });
  await first;
  // An item that comes during the wait does not join the failed batch.
  advance(1_000);
  await transport.flush();
  assert.deepEqual(sent.slice(1), [
    { kind: 'analytics', events: [item(1), item(2)] },
  ]);
});

await test('clear drops what waits and keeps the transport running', async () => {
  const { transport, sent, drops, advance } = harness([
    { kind: 'retry', waitMs: 1_000 },
  ]);
  transport.push(item(1));
  await transport.flush();
  transport.push(item(2));
  transport.clear();
  assert.deepEqual(drops, [['cleared', 2]]);
  advance(1_000);
  transport.push(item(3));
  await transport.flush();
  assert.deepEqual(sent.at(-1), { kind: 'analytics', events: [item(3)] });
});

await test('a batch that is sending when the transport clears never comes back', async () => {
  let answer: ((outcome: SendOutcome) => void) | undefined;
  const sent: IngestBatch[] = [];
  const { transport, drops, advance } = harness([], {
    send: (batch) => {
      sent.push(batch);
      return new Promise((resolve) => {
        answer = resolve;
      });
    },
  });
  transport.push(item(1));
  const first = transport.flush();
  await Promise.resolve();
  // The account opts out while the batch is on the way, and the server then
  // asks for a retry.
  transport.clear();
  answer?.({ kind: 'retry', waitMs: null });
  await first;
  assert.deepEqual(drops, [['cleared', 1]]);
  advance(600_000);
  void transport.flush();
  await Promise.resolve();
  transport.flushWithBeacon();
  assert.equal(sent.length, 1);
});

await test('an answer of the route says what happens to its batch', () => {
  const now = Date.parse('2026-12-08T10:00:00.000Z');
  assert.deepEqual(readIngestAnswer(202, null, now), { kind: 'sent' });
  assert.deepEqual(readIngestAnswer(404, null, now), { kind: 'off' });
  assert.deepEqual(readIngestAnswer(400, null, now), { kind: 'refused' });
  assert.deepEqual(readIngestAnswer(413, null, now), { kind: 'refused' });
  assert.deepEqual(readIngestAnswer(429, '30', now), {
    kind: 'retry',
    waitMs: 30_000,
  });
  assert.deepEqual(
    readIngestAnswer(503, 'Tue, 08 Dec 2026 10:01:00 GMT', now),
    { kind: 'retry', waitMs: 60_000 },
  );
  assert.deepEqual(readIngestAnswer(500, 'soon', now), {
    kind: 'retry',
    waitMs: null,
  });
});
