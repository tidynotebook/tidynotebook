import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogger, type LogRecord } from '@tidynotebook/logging';
import {
  defaultAnalyticsPolicy,
  type AnalyticsConsent,
  type AnalyticsPolicy,
} from '@tidynotebook/core';
import {
  consentReadTimeoutMs,
  createAnalyticsRecorder,
  type RecorderOptions,
} from './recorder.ts';
import { pseudonymOf } from './pseudonym.ts';
import { SinkError, type OutgoingEvent } from './sinks.ts';

const idKey = 'k'.repeat(32);
const alice = '00000000-0000-4000-8000-000000000001';
const bob = '00000000-0000-4000-8000-000000000002';
/** A client time just before the clock of the harness. */
const clientTime = '2026-12-08T10:14:00.000Z';

/** The consent period of an account in these tests until it opts in again. */
const firstPeriod = (accountId: string) => `period-of-${accountId}`;

/** Every listed account allows analytics, from its start. */
function allowAll(
  accountIds: readonly string[],
): ReadonlyMap<string, AnalyticsConsent> {
  return new Map(
    accountIds.map((accountId) => [
      accountId,
      { since: null, period: firstPeriod(accountId) },
    ]),
  );
}

function harness(
  overrides: Partial<RecorderOptions> & {
    readonly refused?: readonly string[];
    readonly failures?: SinkError[];
  } = {},
) {
  const sent: OutgoingEvent[][] = [];
  const logs: LogRecord[] = [];
  const failures = overrides.failures ?? [];
  const recorder = createAnalyticsRecorder({
    policy: defaultAnalyticsPolicy,
    idKey,
    sink: {
      name: 'test',
      send: (batch) => {
        const failure = failures.shift();
        if (failure !== undefined) return Promise.reject(failure);
        sent.push([...batch]);
        return Promise.resolve();
      },
    },
    allowed: (accountIds) =>
      Promise.resolve(
        allowAll(
          accountIds.filter(
            (accountId) => !(overrides.refused ?? []).includes(accountId),
          ),
        ),
      ),
    logger: createLogger(
      { write: (record) => logs.push(record) },
      { now: () => 'time' },
    ),
    now: () => new Date('2026-12-08T10:15:00.000Z'),
    flushIntervalMs: 60_000,
    ...overrides,
  });
  return { recorder, sent, logs };
}

await test('a captured event leaves with a pseudonym and catalog facts', async () => {
  const { recorder, sent } = harness();
  recorder.capture({ accountId: alice }, 'task.completed', {
    client: 'web',
  });
  await recorder.flush();
  assert.equal(sent.length, 1);
  const [event] = sent[0] ?? [];
  assert.equal(event?.name, 'task.completed');
  assert.equal(event?.distinctId, pseudonymOf(idKey, alice));
  assert.notEqual(event?.distinctId, alice);
  assert.equal(event?.timestamp, '2026-12-08T10:15:00.000Z');
  assert.deepEqual(event?.properties, {
    client: 'web',
    feature: 'tasks',
    priority: 'p1',
    source: 'server',
    catalog_version: 2,
  });
  await recorder.close();
});

await test('a recorded event keeps the time that its key came from', async () => {
  const { recorder, sent } = harness();
  recorder.record(
    { accountId: alice },
    { name: 'note.edited', properties: { client: 'web' } },
    'edit:w1:n1:0',
    new Date('2026-12-08T09:59:59.999Z'),
  );
  await recorder.flush();
  assert.equal(sent[0]?.[0]?.timestamp, '2026-12-08T09:59:59.999Z');
  await recorder.close();
});

await test('an account that refused and a request with DNT send nothing', async () => {
  const { recorder, sent } = harness({ refused: [bob] });
  recorder.capture({ accountId: bob }, 'workspace.created', {});
  recorder.capture(
    { accountId: alice, doNotTrack: true },
    'workspace.created',
    {},
  );
  recorder.capture({ accountId: alice }, 'workspace.created', {});
  await recorder.flush();
  assert.deepEqual(
    sent.flat().map((event) => event.distinctId),
    [pseudonymOf(idKey, alice)],
  );
  await recorder.close();
});

await test('the policy drops low priority and disabled events', async () => {
  const policy: AnalyticsPolicy = {
    minPriority: 'p1',
    disabledEvents: ['workspace.created'],
  };
  const { recorder, sent } = harness({ policy });
  recorder.capture({ accountId: alice }, 'note.edited', { client: 'web' });
  recorder.capture({ accountId: alice }, 'workspace.created', {});
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  assert.deepEqual(
    sent.flat().map((event) => event.name),
    ['account.signed_in'],
  );
  await recorder.close();
});

await test('a client event passes ingest, and a server event from a client fails', async () => {
  const { recorder, sent, logs } = harness();
  assert.equal(
    recorder.ingest(
      { accountId: alice },
      'search.performed',
      { results: '2-10' },
      'c1',
      clientTime,
      firstPeriod(alice),
    ),
    'accepted',
  );
  assert.equal(
    recorder.ingest(
      { accountId: alice },
      'account.signed_in',
      {},
      'c2',
      clientTime,
      firstPeriod(alice),
    ),
    'dropped',
  );
  assert.equal(
    recorder.ingest(
      { accountId: alice },
      'search.performed',
      { results: 'my secret query' },
      'c3',
      clientTime,
      firstPeriod(alice),
    ),
    'dropped',
  );
  await recorder.flush();
  assert.deepEqual(
    sent.flat().map((event) => event.name),
    ['search.performed'],
  );
  const dropped = logs.filter(
    (record) => record['event'] === 'analytics.dropped',
  );
  assert.deepEqual(
    dropped.map((record) => [record['reason'], record['count']]),
    [
      ['wrong_source', 1],
      ['invalid_value', 1],
    ],
  );
  assert.ok(!JSON.stringify(logs).includes('secret'));
  await recorder.close();
});

await test('account.active leaves once a day with an id that every replica shares', async () => {
  const first = harness();
  const second = harness();
  first.recorder.markActive({ accountId: alice }, 'web');
  first.recorder.markActive({ accountId: alice }, 'mcp');
  second.recorder.markActive({ accountId: alice }, 'api');
  await first.recorder.flush();
  await second.recorder.flush();
  const [one] = first.sent.flat();
  const [two] = second.sent.flat();
  assert.equal(first.sent.flat().length, 1);
  assert.equal(one?.name, 'account.active');
  assert.equal(one?.timestamp, '2026-12-08T00:00:00.000Z');
  assert.equal(one?.uuid, two?.uuid);
  assert.match(
    one?.uuid ?? '',
    /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  await first.recorder.close();
  await second.recorder.close();
});

await test('a batch that can pass later is sent again, and one that cannot is dropped', async () => {
  const failures = [new SinkError('status 503', true)];
  const { recorder, sent, logs } = harness({ failures });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  assert.equal(sent.length, 0);
  await recorder.flush();
  assert.equal(sent.length, 1);
  failures.push(new SinkError('status 400', false));
  recorder.capture({ accountId: alice }, 'workspace.created', {});
  await recorder.flush();
  assert.equal(sent.length, 1);
  await recorder.flush();
  assert.equal(sent.length, 1);
  const failed = logs.filter(
    (record) => record['event'] === 'analytics.sink_failed',
  );
  assert.deepEqual(
    failed.map((record) => record['cause']),
    ['status 503', 'status 400'],
  );
  await recorder.close();
});

await test('a full queue drops new events and counts them', async () => {
  const { recorder, sent, logs } = harness({ maxQueue: 2, batchSize: 10 });
  for (let index = 0; index < 4; index += 1)
    recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  assert.equal(sent.flat().length, 2);
  assert.ok(
    logs.some(
      (record) =>
        record['event'] === 'analytics.dropped' &&
        record['reason'] === 'queue_full' &&
        record['count'] === 2,
    ),
  );
  await recorder.close();
});

function switchable() {
  const refused = new Set<string>();
  const since = new Map<string, number>();
  const periods = new Map<string, string>();
  const reads: string[][] = [];
  const timeouts: number[] = [];
  const allowed: RecorderOptions['allowed'] = (accountIds, read) => {
    reads.push([...accountIds]);
    timeouts.push(read.timeoutMs);
    return Promise.resolve(
      new Map(
        accountIds
          .filter((accountId) => !refused.has(accountId))
          .map((accountId) => [
            accountId,
            {
              since: since.get(accountId) ?? null,
              period: periods.get(accountId) ?? firstPeriod(accountId),
            },
          ]),
      ),
    );
  };
  return { refused, since, periods, reads, timeouts, allowed };
}

await test('the choice is read before every attempt and never cached', async () => {
  const consent = switchable();
  const { recorder, sent } = harness({ allowed: consent.allowed });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  recorder.capture({ accountId: bob }, 'account.signed_in', {});
  recorder.capture({ accountId: alice }, 'workspace.created', {});
  await recorder.flush();
  assert.deepEqual(consent.reads, [[alice, bob]]);
  // An opt-out written by another replica stops the next attempt here.
  consent.refused.add(alice);
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  assert.equal(sent.flat().length, 3);
  assert.equal(consent.reads.length, 2);
  await recorder.close();
});

await test('a failed batch is not sent again after its account opts out', async () => {
  const consent = switchable();
  const failures = [new SinkError('status 503', true)];
  const { recorder, sent } = harness({ allowed: consent.allowed, failures });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  recorder.capture({ accountId: bob }, 'account.signed_in', {});
  await recorder.flush();
  assert.equal(sent.length, 0);
  consent.refused.add(alice);
  await recorder.flush();
  assert.deepEqual(
    sent.flat().map((event) => event.distinctId),
    [pseudonymOf(idKey, bob)],
  );
  await recorder.close();
});

await test('a choice that cannot be read sends nothing and tries again', async () => {
  let fail = true;
  const { recorder, sent } = harness({
    allowed: (accountIds) =>
      fail
        ? Promise.reject(new Error('database down'))
        : Promise.resolve(allowAll(accountIds)),
  });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  assert.equal(sent.length, 0);
  fail = false;
  await recorder.flush();
  assert.equal(sent.flat().length, 1);
  await recorder.close();
});

await test('failed batches count against the one bound of the queue', async () => {
  const outage = () => new SinkError('status 503', true);
  const failures = [outage(), outage(), outage(), outage()];
  const { recorder, sent, logs } = harness({
    failures,
    maxQueue: 3,
    batchSize: 2,
    maxAttempts: 5,
  });
  for (let index = 0; index < 3; index += 1)
    recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  // Both batches failed and wait. The queue is full, so a new event drops.
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  assert.equal(sent.length, 0);
  assert.ok(
    logs.some(
      (record) =>
        record['event'] === 'analytics.dropped' &&
        record['reason'] === 'queue_full',
    ),
  );
  await recorder.close(10);
});

await test('close aborts a delivery that runs past its deadline', async () => {
  let aborted = false;
  const { recorder, logs } = harness({
    sink: {
      name: 'stuck',
      send: (_batch, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            aborted = true;
            reject(new SinkError('AbortError', true));
          });
        }),
    },
  });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  void recorder.flush();
  const started = Date.now();
  await recorder.close(20);
  assert.ok(Date.now() - started < 1000);
  assert.equal(aborted, true);
  assert.ok(
    logs.some(
      (record) =>
        record['event'] === 'analytics.dropped' &&
        record['reason'] === 'closed',
    ),
  );
});

await test('a client event id gives the same outgoing id on every replica', async () => {
  const first = harness();
  const second = harness();
  for (const { recorder } of [first, second])
    recorder.ingest(
      { accountId: alice },
      'search.performed',
      { results: '0' },
      '6f1c3b2a-0000-4000-8000-000000000001',
      clientTime,
      firstPeriod(alice),
    );
  await first.recorder.flush();
  await second.recorder.flush();
  assert.equal(first.sent.flat()[0]?.uuid, second.sent.flat()[0]?.uuid);
  await first.recorder.close();
  await second.recorder.close();
});

await test('a replay after UTC midnight keeps the id and the time of the event', async () => {
  const happenedAt = '2026-03-01T23:59:30.000Z';
  const clock = (iso: string) => () => new Date(iso);
  const before = harness({ now: clock('2026-03-01T23:59:31.000Z') });
  const after = harness({ now: clock('2026-03-02T00:03:00.000Z') });
  for (const { recorder } of [before, after])
    recorder.ingest(
      { accountId: alice },
      'search.performed',
      { results: '0' },
      '6f1c3b2a-0000-4000-8000-000000000002',
      happenedAt,
      firstPeriod(alice),
    );
  await before.recorder.flush();
  await after.recorder.flush();
  const [first] = before.sent.flat();
  const [second] = after.sent.flat();
  assert.equal(first?.uuid, second?.uuid);
  assert.equal(first?.timestamp, happenedAt);
  assert.equal(second?.timestamp, happenedAt);
  await before.recorder.close();
  await after.recorder.close();
});

await test('a client time outside the window drops the event, and a time inside it stays as sent', async () => {
  const serverTime = '2026-03-02T12:00:00.000Z';
  const { recorder, sent } = harness({ now: () => new Date(serverTime) });
  const send = (id: string, at: string) =>
    recorder.ingest(
      { accountId: alice },
      'search.performed',
      { results: '0' },
      id,
      at,
      firstPeriod(alice),
    );
  assert.equal(send('old', '2026-03-01T11:59:59.000Z'), 'dropped');
  assert.equal(send('bad', 'not a time'), 'dropped');
  assert.equal(send('ahead', '2026-03-02T12:10:01.000Z'), 'dropped');
  assert.equal(send('near', '2026-03-02T12:05:00.000Z'), 'accepted');
  assert.equal(send('offset', '2026-03-02T13:05:00.123456+01:00'), 'accepted');
  await recorder.flush();
  assert.deepEqual(
    sent.flat().map((event) => event.timestamp),
    ['2026-03-02T12:05:00.000Z', '2026-03-02T13:05:00.123456+01:00'],
  );
  await recorder.close();
});

await test('close cuts a consent read that runs past its deadline', async () => {
  const { recorder, sent, logs } = harness({
    allowed: () =>
      new Promise<ReadonlyMap<string, AnalyticsConsent>>(() => undefined),
  });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  void recorder.flush();
  const started = Date.now();
  await recorder.close(20);
  assert.ok(Date.now() - started < 1000);
  assert.equal(sent.length, 0);
  assert.ok(
    logs.some(
      (record) =>
        record['event'] === 'analytics.dropped' &&
        record['reason'] === 'closed' &&
        record['count'] === 1,
    ),
  );
});

await test('a batch that is sending keeps its place in the bound', async () => {
  let release: (() => void) | undefined;
  let calls = 0;
  const sent: OutgoingEvent[][] = [];
  const { recorder, logs } = harness({
    maxQueue: 2,
    batchSize: 2,
    sink: {
      name: 'slow',
      send: (batch) => {
        calls += 1;
        if (calls > 1) {
          sent.push([...batch]);
          return Promise.resolve();
        }
        return new Promise((_resolve, reject) => {
          release = () => {
            reject(new SinkError('status 503', true));
          };
        });
      },
    },
  });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  recorder.capture({ accountId: alice }, 'task.completed', { client: 'web' });
  const first = recorder.flush();
  await new Promise((resolve) => setImmediate(resolve));
  // The batch is sending, so the queue is full and a new event drops.
  recorder.capture({ accountId: bob }, 'account.signed_in', {});
  release?.();
  await first;
  // The failed batch came back with its room and goes alone.
  await recorder.flush();
  assert.equal(sent.length, 1);
  assert.deepEqual(
    sent[0]?.map((event) => event.name),
    ['account.signed_in', 'task.completed'],
  );
  assert.ok(
    logs.some(
      (record) =>
        record['event'] === 'analytics.dropped' &&
        record['reason'] === 'queue_full',
    ),
  );
  await recorder.close();
});

await test('an event taken while the account was off is not sent after it turns on', async () => {
  const consent = switchable();
  let time = Date.parse('2026-12-08T10:00:00.000Z');
  const { recorder, sent } = harness({
    allowed: consent.allowed,
    now: () => new Date(time),
  });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  // The account turned analytics off and on again before the flush.
  time += 1_000;
  consent.since.set(alice, time);
  time += 1_000;
  recorder.capture({ accountId: alice }, 'task.completed', { client: 'web' });
  await recorder.flush();
  assert.deepEqual(
    sent.flat().map((event) => event.name),
    ['task.completed'],
  );
  await recorder.close();
});

await test('a consent read during shutdown gets only the time that is left', async () => {
  const consent = switchable();
  const { recorder } = harness({ allowed: consent.allowed });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.close(200);
  assert.equal(consent.timeouts[0], consentReadTimeoutMs);
  assert.ok((consent.timeouts[1] ?? 0) <= 200);
  assert.ok((consent.timeouts[1] ?? 0) >= 1);
});

await test('a browser event of an earlier consent period is not sent', async () => {
  const consent = switchable();
  const since = Date.parse('2026-12-08T10:10:00.000Z');
  consent.since.set(alice, since);
  consent.periods.set(alice, 'second-period');
  const { recorder, sent } = harness({ allowed: consent.allowed });
  const send = (id: string, period: string) =>
    recorder.ingest(
      { accountId: alice },
      'search.performed',
      { results: '0' },
      id,
      clientTime,
      period,
    );
  // A stale tab recorded this event in the period before the last opt-in.
  assert.equal(send('stale', firstPeriod(alice)), 'accepted');
  assert.equal(send('current', 'second-period'), 'accepted');
  await recorder.flush();
  assert.equal(sent.flat().length, 1);
  await recorder.close();
});

await test('a browser event with the period of another account is not sent', async () => {
  const consent = switchable();
  const { recorder, sent } = harness({ allowed: consent.allowed });
  // A tab of the former account sends its queue after another tab signed in
  // as alice, so the session names alice and the event names bob's period.
  recorder.ingest(
    { accountId: alice },
    'search.performed',
    { results: '0' },
    'former-account',
    clientTime,
    firstPeriod(bob),
  );
  recorder.ingest(
    { accountId: alice },
    'search.performed',
    { results: '1' },
    'own-account',
    clientTime,
    firstPeriod(alice),
  );
  await recorder.flush();
  assert.deepEqual(
    sent.flat().map((event) => event.properties['results']),
    ['1'],
  );
  await recorder.close();
});

await test('a billing event leaves with the core pseudonym, its fact time and a stable id', async () => {
  const first = harness();
  const second = harness();
  const at = new Date('2026-12-08T09:00:00.000Z');
  const properties = { plan: 'pro', interval: 'year', seats: 3 };
  for (const { recorder } of [first, second])
    assert.equal(
      recorder.recordBilling(
        alice,
        'subscription.started',
        properties,
        'started:sub_1',
        at,
      ),
      'accepted',
    );
  await first.recorder.flush();
  await second.recorder.flush();
  const [one] = first.sent.flat();
  const [two] = second.sent.flat();
  assert.equal(one?.distinctId, pseudonymOf(idKey, alice));
  assert.equal(one?.timestamp, at.toISOString());
  assert.equal(one?.uuid, two?.uuid);
  assert.deepEqual(one?.properties, {
    ...properties,
    feature: 'billing',
    priority: 'p0',
    source: 'billing',
    catalog_version: 2,
  });
  await first.recorder.close();
  await second.recorder.close();
});

await test('a billing event outside the catalog, its source or its time is dropped', async () => {
  const { recorder, sent } = harness();
  const at = new Date('2026-12-08T09:00:00.000Z');
  assert.equal(
    recorder.recordBilling(alice, 'account.signed_in', {}, 'k1', at),
    'dropped',
  );
  assert.equal(
    recorder.recordBilling(
      alice,
      'subscription.ended',
      { plan: 'pro', cause: 'refund', email: 'a@b.c' },
      'k2',
      at,
    ),
    'dropped',
  );
  assert.equal(
    recorder.recordBilling(
      alice,
      'subscription.payment_failed',
      { plan: 'pro' },
      'k3',
      new Date('2026-12-08T11:00:00.000Z'),
    ),
    'dropped',
  );
  await recorder.flush();
  assert.equal(sent.flat().length, 0);
  await recorder.close();
});

await test('a billing event before the account turned analytics on is not sent', async () => {
  const consent = switchable();
  consent.since.set(alice, Date.parse('2026-12-08T09:30:00.000Z'));
  const { recorder, sent } = harness({ allowed: consent.allowed });
  recorder.recordBilling(
    alice,
    'subscription.cancel_scheduled',
    { plan: 'standard' },
    'before',
    new Date('2026-12-08T09:00:00.000Z'),
  );
  recorder.recordBilling(
    alice,
    'subscription.cancel_scheduled',
    { plan: 'standard' },
    'after',
    new Date('2026-12-08T10:00:00.000Z'),
  );
  consent.refused.add(bob);
  recorder.recordBilling(
    bob,
    'subscription.payment_failed',
    { plan: 'pro' },
    'refused',
    new Date('2026-12-08T10:00:00.000Z'),
  );
  await recorder.flush();
  assert.deepEqual(
    sent.flat().map((event) => event.timestamp),
    ['2026-12-08T10:00:00.000Z'],
  );
  await recorder.close();
});

await test('a switch of the operator drops the events that wait and the new ones', async () => {
  let off = false;
  const { recorder, sent, logs } = harness({ switchedOff: () => off });
  recorder.markActive({ accountId: alice }, 'web');
  off = true;
  recorder.markActive({ accountId: bob }, 'web');
  assert.equal(recorder.policy, null);
  await recorder.flush();
  assert.equal(sent.length, 0);
  assert.deepEqual(
    logs.map(({ event, reason, count }) => ({ event, reason, count })),
    [{ event: 'analytics.dropped', reason: 'switched_off', count: 1 }],
  );
  off = false;
  recorder.markActive({ accountId: bob }, 'web');
  assert.equal(recorder.policy, defaultAnalyticsPolicy);
  await recorder.flush();
  assert.equal(sent.flat().length, 1);
  await recorder.close();
});
