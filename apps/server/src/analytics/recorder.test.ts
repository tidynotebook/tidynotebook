import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogger, type LogRecord } from '@notesapp/logging';
import { defaultAnalyticsPolicy, type AnalyticsPolicy } from '@notesapp/core';
import { createAnalyticsRecorder, type RecorderOptions } from './recorder.ts';
import { pseudonymOf } from './pseudonym.ts';
import { SinkError, type OutgoingEvent } from './sinks.ts';

const idKey = 'k'.repeat(32);
const alice = '00000000-0000-4000-8000-000000000001';
const bob = '00000000-0000-4000-8000-000000000002';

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
    allowed: (accountId) =>
      Promise.resolve(!(overrides.refused ?? []).includes(accountId)),
    logger: createLogger(
      { write: (record) => logs.push(record) },
      () => 'time',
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
    overdue: false,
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
    overdue: false,
    feature: 'tasks',
    priority: 'p1',
    source: 'server',
    catalog_version: 1,
  });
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
  recorder.capture({ accountId: alice }, 'account.verified', {});
  await recorder.flush();
  assert.deepEqual(
    sent.flat().map((event) => event.name),
    ['account.verified'],
  );
  await recorder.close();
});

await test('a client event passes ingest, and a server event from a client fails', async () => {
  const { recorder, sent, logs } = harness();
  assert.equal(
    recorder.ingest({ accountId: alice }, 'search.performed', {
      results: '2-10',
    }),
    'accepted',
  );
  assert.equal(
    recorder.ingest({ accountId: alice }, 'account.verified', {}),
    'dropped',
  );
  assert.equal(
    recorder.ingest({ accountId: alice }, 'search.performed', {
      results: 'my secret query',
    }),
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

await test('user.active leaves once a day with an id that every replica shares', async () => {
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
  assert.equal(one?.name, 'user.active');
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
  recorder.capture({ accountId: alice }, 'account.verified', {});
  await recorder.flush();
  assert.equal(sent.length, 0);
  await recorder.flush();
  assert.equal(sent.length, 1);
  failures.push(new SinkError('status 400', false));
  recorder.capture({ accountId: alice }, 'account.removed', {});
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

await test('a changed choice applies at once after forget', async () => {
  let allows = true;
  const { recorder, sent } = harness({
    allowed: () => Promise.resolve(allows),
  });
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  allows = false;
  recorder.forget(alice);
  recorder.capture({ accountId: alice }, 'account.signed_in', {});
  await recorder.flush();
  assert.equal(sent.flat().length, 1);
  await recorder.close();
});
