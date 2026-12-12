/**
 * The product analytics ingest, against a real server and database.
 *
 * It proves that a sign-in and a request of the account are reported, that a
 * browser event reaches the sink with a pseudonym, that the
 * account choice and the Do Not Track header stop events, that the stored
 * choice is read through its database function, and that a server with
 * analytics off answers 404.
 *
 * Start the service first:
 *
 * ```sh
 * sudo -n docker compose -f compose.test.yaml up -d --wait
 * ```
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  configureClient,
  getAccount,
  ingestClientBatch,
  signInWithPassword,
  updatePreferences,
} from '@tidynotebook/api-client';
import { defaultAnalyticsPolicy } from '@tidynotebook/core';
import {
  AttemptCounters,
  bootstrapOwner,
  createAnalyticsRecorder,
  createAuth,
  createAuthPool,
  createAuthProtocol,
  createHandlers,
  createIdentityAdapter,
  databaseAttemptCounter,
  loadServerConfig,
  pseudonymOf,
  sessionAllowedBy,
  signInReporter,
  type OutgoingEvent,
  type RecorderOptions,
  type ServerConfig,
} from '@tidynotebook/server';
import {
  createDocumentService,
  openAttachmentStore,
  openFileObjectStore,
  openCoordination,
  openIdentityStore,
  openWorkspaceStore,
} from '@tidynotebook/storage-server';
import { createDisposableDatabase } from './support/database.ts';
import { startTestServer } from './support/server.ts';

function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

function cookieHeader(values: readonly string[]): string {
  return values
    .map((value) => (value.split(';')[0] ?? '').trim())
    .filter((value) => value !== '' && !value.endsWith('='))
    .join('; ');
}

const idKey = 'analytics-test-pseudonym-key-0123456789';
const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'tidynotebook-analytics-'));
const environment = (): Record<string, string> => ({
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
  TIDYNOTEBOOK_AUTH_SECRET: 'analytics-test-secret-value-0123456789',
  TIDYNOTEBOOK_LOG_LEVEL: 'error',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  TIDYNOTEBOOK_INGEST_RATE_LIMIT_MAX: '12',
  TIDYNOTEBOOK_TRUSTED_PROXIES: 'loopback',
});
const config: ServerConfig = loadServerConfig(environment());
const identity = openIdentityStore(database.runtimeUrl);
const content = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  { poolSize: 2 },
);
const attachments = openAttachmentStore(
  database.runtimeUrl,
  openFileObjectStore(storageRoot),
  { poolSize: 2 },
);
const quiet: RecorderOptions['logger'] = {
  bind: () => quiet,
  emit: () => undefined,
};
const sent: OutgoingEvent[] = [];
const analytics = createAnalyticsRecorder({
  policy: defaultAnalyticsPolicy,
  idKey,
  sink: {
    name: 'test',
    send: (batch) => {
      sent.push(...batch);
      return Promise.resolve();
    },
  },
  allowed: (accountIds, read) =>
    identity.usageAnalyticsAllowedAccounts(accountIds, read),
  logger: quiet,
  flushIntervalMs: 60_000,
});
const authPool = createAuthPool(config);
const auth = await createAuth(
  config,
  {
    mail: null,
    sessionAllowed: sessionAllowedBy(identity),
    onSessionStarted: signInReporter(analytics, identity),
  },
  authPool,
);
const adapter = createIdentityAdapter({
  auth: auth.auth,
  identity,
  servedOrigins: config.servedOrigins,
});
// Two replicas count in the one table of the installation.
const coordination = openCoordination(database.runtimeUrl, { poolSize: 4 });
const sharedAttempts = databaseAttemptCounter(coordination);
const start = (withAnalytics: boolean, shared = false) =>
  startTestServer({
    environment: environment(),
    handlers: (value) =>
      createHandlers(value, undefined, {
        store: identity,
        content,
        attachments,
        attempts: shared ? sharedAttempts : new AttemptCounters(),
        ...(withAnalytics ? { analytics } : {}),
      }),
    identity: adapter.resolver,
    protocols: [createAuthProtocol(config, auth.auth)],
    ...(withAnalytics ? { analytics } : {}),
  });
const server = await start(true);
const offServer = await start(false);
const replicas = [await start(true, true), await start(true, true)] as const;
configureClient(server.baseUrl, undefined);

const email = 'analytics-owner@notes.invalid';
const password = 'owner-password-123456';
await bootstrapOwner({ config, email, name: 'Analytics Owner', password });
const signedIn = await signInWithPassword({
  headers: { origin: 'http://127.0.0.1' },
  body: { email, password },
});
const cookie = cookieHeader(
  responseOf(signedIn.response).headers.getSetCookie(),
);
const headers = { origin: 'http://127.0.0.1', cookie };
const account = await getAccount({ headers });
const accountId = account.data?.accountId ?? '';
// The sign-in event comes after a lookup of its account, so it can arrive
// before or after the activity of the first request. Wait for both.
const setupEvents: OutgoingEvent[] = [];
for (
  const giveUp = Date.now() + 5_000;
  setupEvents.length < 2 && Date.now() < giveUp;
) {
  await analytics.flush();
  setupEvents.push(...sent.splice(0));
  if (setupEvents.length < 2) await delay(20);
}

// The consent period that the browser saw in the preferences.
let period = account.data?.preferences.usageAnalyticsPeriod ?? '';
const search = () =>
  ({
    id: randomUUID(),
    at: new Date().toISOString(),
    consent: period,
    name: 'search.performed',
    properties: { results: '2-10' },
  }) as const;

await test('a sign-in and the first request of the day are reported', () => {
  assert.deepEqual(
    setupEvents
      .map((event) => `${event.name} ${String(event.properties['client'])}`)
      .sort(),
    ['account.active web', 'account.signed_in undefined'],
  );
  assert.ok(
    setupEvents.every(
      (event) => event.distinctId === pseudonymOf(idKey, accountId),
    ),
  );
});

await test('a browser event reaches the sink with a pseudonym', async () => {
  const answer = await ingestClientBatch({
    headers,
    body: {
      kind: 'analytics',
      events: [
        search(),
        {
          id: randomUUID(),
          at: new Date().toISOString(),
          consent: period,
          name: 'account.signed_in',
          properties: {},
        },
        {
          id: randomUUID(),
          at: new Date().toISOString(),
          consent: period,
          name: 'search.performed',
          properties: { results: 'my query' },
        },
      ],
    },
  });
  assert.equal(responseOf(answer.response).status, 202);
  await analytics.flush();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.name, 'search.performed');
  assert.equal(sent[0]?.distinctId, pseudonymOf(idKey, accountId));
  assert.ok(!JSON.stringify(sent).includes(accountId));
  assert.ok(!JSON.stringify(sent).includes(email));
});

await test('Do Not Track and Global Privacy Control stop every event', async () => {
  sent.length = 0;
  for (const header of [{ dnt: '1' }, { 'sec-gpc': '1' }]) {
    const answer = await ingestClientBatch({
      headers: { ...headers, ...header },
      body: { kind: 'analytics', events: [search()] },
    });
    assert.equal(responseOf(answer.response).status, 202);
  }
  await analytics.flush();
  assert.deepEqual(sent, []);
});

await test('an account that turns analytics off sends nothing', async () => {
  sent.length = 0;
  const off = await updatePreferences({
    headers,
    body: { usageAnalytics: false },
  });
  assert.equal(off.data?.usageAnalytics, false);
  assert.equal(await identity.usageAnalyticsAllowed(accountId), false);
  assert.deepEqual(
    await identity.usageAnalyticsAllowedAccounts([accountId]),
    new Map(),
  );
  await ingestClientBatch({
    headers,
    body: { kind: 'analytics', events: [search()] },
  });
  // The account turns analytics on again before the flush. The event of
  // the period without consent still sends nothing.
  await updatePreferences({ headers, body: { usageAnalytics: true } });
  assert.equal(await identity.usageAnalyticsAllowed(accountId), true);
  const consent = (
    await identity.usageAnalyticsAllowedAccounts([accountId])
  ).get(accountId);
  assert.equal(typeof consent?.since, 'number');
  assert.notEqual(consent?.period, period);
  await analytics.flush();
  assert.deepEqual(sent, []);
  // A tab that still names the earlier period sends nothing either, and the
  // preferences name the new period.
  await ingestClientBatch({
    headers,
    body: { kind: 'analytics', events: [search()] },
  });
  await analytics.flush();
  assert.deepEqual(sent, []);
  const current = await getAccount({ headers });
  period = current.data?.preferences.usageAnalyticsPeriod ?? '';
  assert.equal(period, consent?.period);
  await ingestClientBatch({
    headers,
    body: { kind: 'analytics', events: [search()] },
  });
  await analytics.flush();
  assert.equal(sent.length, 1);
  sent.length = 0;
});

await test('an unknown account allows nothing', async () => {
  const unknown = '00000000-0000-4000-8000-0000000000ff';
  assert.equal(await identity.usageAnalyticsAllowed(unknown), false);
  assert.deepEqual(
    [
      ...(
        await identity.usageAnalyticsAllowedAccounts([accountId, unknown])
      ).keys(),
    ],
    [accountId],
  );
});

await test('the consent read sees an opt-out that commits after its transaction begins', async (t) => {
  // The opt-out commits on another connection just after the deadline
  // statement of the read, which is the first statement of its transaction.
  const writer = new pg.Client({ connectionString: database.migrationUrl });
  await writer.connect();
  const optOut = (allows: boolean) =>
    writer.query(
      'update account_preferences set usage_analytics = $2 where account_id = $1',
      [accountId, allows],
    );
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let armed = true;
  const mocked = t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]): unknown {
      const callback = args.at(-1);
      if (
        !armed ||
        this === writer ||
        typeof args[0] !== 'string' ||
        !args[0].includes("set_config('statement_timeout'") ||
        // A checkout sets its session limits too. The transaction deadline
        // is the one with `is_local` true.
        !Array.isArray(args[1]) ||
        args[1].at(-1) !== true ||
        typeof callback !== 'function'
      )
        return Reflect.apply(query, this, args);
      armed = false;
      // The pool client passes a callback. The opt-out commits before the
      // callback tells the read that the statement finished.
      return Reflect.apply(query, this, [
        ...args.slice(0, -1),
        (error: unknown, result: unknown) => {
          void optOut(false).then(
            () => Reflect.apply(callback, undefined, [error, result]),
            (failure: unknown) => Reflect.apply(callback, undefined, [failure]),
          );
        },
      ]);
    },
  );
  // A pool client binds its query method when it connects, so the read
  // uses a store whose client connects after the mock.
  const reader = openIdentityStore(database.runtimeUrl, { poolSize: 1 });
  try {
    const read = await reader.usageAnalyticsAllowedAccounts([accountId]);
    assert.equal(armed, false);
    assert.deepEqual(read, new Map());
  } finally {
    mocked.mock.restore();
    await reader.close();
    await optOut(true);
    await writer.end();
  }
  const current = await getAccount({ headers });
  period = current.data?.preferences.usageAnalyticsPeriod ?? '';
});

await test('a consent period is random for each account and each opt-in', async () => {
  const writer = new pg.Client({ connectionString: database.migrationUrl });
  await writer.connect();
  try {
    const periods = new Set<string>();
    const read = async () => {
      const rows = await writer.query<{ period: string }>(
        'select usage_analytics_period as period from account_preferences where account_id = $1',
        [accountId],
      );
      return rows.rows[0]?.period ?? '';
    };
    periods.add(await read());
    // Opt-ins back to back in one transaction share one transaction time
    // and still get different ids. A plain update keeps the period, and a
    // write of the column is ignored.
    await writer.query('begin');
    for (let index = 0; index < 2; index += 1) {
      for (const allows of [false, true])
        await writer.query(
          'update account_preferences set usage_analytics = $2 where account_id = $1',
          [accountId, allows],
        );
      periods.add(await read());
    }
    await writer.query('commit');
    assert.equal(periods.size, 3);
    const kept = await read();
    await writer.query(
      'update account_preferences set usage_analytics_period = gen_random_uuid(), usage_analytics = true where account_id = $1',
      [accountId],
    );
    assert.equal(await read(), kept);
  } finally {
    await writer.end();
  }
  const current = await getAccount({ headers });
  period = current.data?.preferences.usageAnalyticsPeriod ?? '';
  assert.match(period, /^[0-9a-f-]{36}$/);
});

await test('an account with no settings row can turn analytics off', async () => {
  const writer = new pg.Client({ connectionString: database.migrationUrl });
  await writer.connect();
  try {
    await writer.query(
      'delete from account_preferences where account_id = $1',
      [accountId],
    );
    // With no row, the account allows analytics and its id names its period.
    assert.deepEqual(
      await identity.usageAnalyticsAllowedAccounts([accountId]),
      new Map([[accountId, { since: null, period: accountId }]]),
    );
    const before = await getAccount({ headers });
    assert.equal(before.data?.preferences.usageAnalyticsPeriod, accountId);
    const off = await updatePreferences({
      headers,
      body: { usageAnalytics: false },
    });
    assert.equal(off.data?.usageAnalytics, false);
    assert.equal(await identity.usageAnalyticsAllowed(accountId), false);
    assert.deepEqual(
      await identity.usageAnalyticsAllowedAccounts([accountId]),
      new Map(),
    );
    const on = await updatePreferences({
      headers,
      body: { usageAnalytics: true },
    });
    period = on.data?.usageAnalyticsPeriod ?? '';
    assert.notEqual(period, accountId);
    assert.notEqual(period, off.data?.usageAnalyticsPeriod);
  } finally {
    await writer.end();
  }
});

await test('an insert cannot choose its own consent period or start', async () => {
  const writer = new pg.Client({ connectionString: database.migrationUrl });
  await writer.connect();
  const supplied = '11111111-1111-4111-8111-111111111111';
  try {
    await writer.query(
      'delete from account_preferences where account_id = $1',
      [accountId],
    );
    await writer.query(
      `insert into account_preferences
         (account_id, usage_analytics_since, usage_analytics_period)
         values ($1, now() - interval '1 day', $2)`,
      [accountId, supplied],
    );
    const rows = await writer.query<{ since: Date | null; period: string }>(
      `select usage_analytics_since as since, usage_analytics_period as period
         from account_preferences where account_id = $1`,
      [accountId],
    );
    assert.equal(rows.rows[0]?.since, null);
    assert.notEqual(rows.rows[0]?.period, supplied);
    assert.match(rows.rows[0]?.period ?? '', /^[0-9a-f-]{36}$/);
  } finally {
    await writer.end();
  }
  const current = await getAccount({ headers });
  period = current.data?.preferences.usageAnalyticsPeriod ?? '';
});

await test('a replayed event id makes one event', async () => {
  sent.length = 0;
  const event = search();
  for (let index = 0; index < 2; index += 1)
    await ingestClientBatch({
      headers,
      body: { kind: 'analytics', events: [event, event] },
    });
  await analytics.flush();
  assert.equal(sent.length, 1);
});

await test('a request with no session is refused', async () => {
  const answer = await ingestClientBatch({
    headers: { origin: 'http://127.0.0.1' },
    body: { kind: 'analytics', events: [search()] },
  });
  assert.equal(responseOf(answer.response).status, 401);
});

await test('one account has one batch budget over replicas and addresses', async () => {
  // Each batch comes from a new IPv4 address or a new IPv6 /64 prefix, and
  // the batches alternate between two replicas, so only the account key
  // stays the same.
  const address = (index: number) =>
    index % 2 === 0
      ? `203.0.113.${String(index + 1)}`
      : `2001:db8:${String(index)}::1`;
  const statuses: number[] = [];
  let retryAfter: string | null = null;
  try {
    for (let index = 0; index <= config.rateLimit.ingestMax + 1; index += 1) {
      const replica = replicas[index % 2] ?? replicas[0];
      configureClient(replica.baseUrl, undefined);
      const answer = responseOf(
        (
          await ingestClientBatch({
            headers: { ...headers, 'x-forwarded-for': address(index) },
            body: { kind: 'analytics', events: [search()] },
          })
        ).response,
      );
      statuses.push(answer.status);
      retryAfter = answer.headers.get('retry-after') ?? retryAfter;
    }
  } finally {
    configureClient(server.baseUrl, undefined);
  }
  assert.deepEqual(statuses, [
    ...Array.from({ length: config.rateLimit.ingestMax }, () => 202),
    429,
    429,
  ]);
  assert.match(retryAfter ?? '', /^[1-9][0-9]*$/);
  // A refused batch writes nothing: neither its new address nor the full
  // account counts one more.
  const window = config.rateLimit.windowSeconds * 1000;
  const account = await coordination.readAttempt(
    `ingest-account:${accountId}`,
    window,
  );
  assert.equal(account.current, config.rateLimit.ingestMax);
  const refused = await coordination.readAttempt(
    `ingest:${address(config.rateLimit.ingestMax)}`,
    window,
  );
  assert.equal(refused.current, 0);
  const admitted = await coordination.readAttempt(
    `ingest:${address(0)}`,
    window,
  );
  assert.equal(admitted.current, 1);
});

await test('a server with analytics off answers 404', async () => {
  configureClient(offServer.baseUrl, undefined);
  try {
    const answer = await ingestClientBatch({
      headers,
      body: { kind: 'analytics', events: [search()] },
    });
    assert.equal(responseOf(answer.response).status, 404);
  } finally {
    configureClient(server.baseUrl, undefined);
  }
});

await analytics.close();
await server.close();
await offServer.close();
for (const replica of replicas) await replica.close();
await coordination.close();
await auth.close();
await authPool.end();
await attachments.close();
await content.close();
await identity.close();
await rm(storageRoot, { recursive: true, force: true });
