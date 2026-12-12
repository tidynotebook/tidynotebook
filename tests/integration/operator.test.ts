/**
 * The operator API and the portal handoff, through the served composition
 * (record 0190).
 *
 * One installation runs with an operator token file and an account portal,
 * and a second one on the same database runs with neither. Each check reads
 * what a service of the operator gets: the status, the problem code, and the
 * state that the next read shows.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import {
  acceptWorkspaceInvite,
  claimOperatorHostedPlanWriter,
  configureClient,
  createInvitation,
  createOwner,
  createWorkspace,
  createWorkspaceInvites,
  findOperatorAccount,
  getAccount,
  getHostedPlan,
  listOperatorAccountEvents,
  listWorkspaceMembers,
  listWorkspaces,
  openAccountPortal,
  readOperatorAccount,
  readOperatorAccountSeats,
  readOperatorHostedPlanWriterCapability,
  readOperatorTotals,
  recordOperatorAnalyticsEvent,
  redeemAccountHandoff,
  registerAccount,
  releaseOperatorHostedPlanWriter,
  removeOperatorAccount,
  setOperatorAccountControls,
  setOperatorHostedPlan,
  type HostedPlanView,
} from '@tidynotebook/api-client';
import {
  createApp,
  loadProtectedEnvironment,
  loadServerConfig,
} from '@tidynotebook/server';
import {
  openIdentityStore,
  readOnlyTransactionCode,
} from '@tidynotebook/storage-server';
import {
  createDisposableDatabase,
  openSession,
  type TestSession,
} from './support/database.ts';
import {
  observeHostedPlan,
  priceUsd,
  storagePressure,
} from '../../apps/web/src/lib/hosted-plan.ts';

function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

/** The stable application error code of a failed generated call. */
function codeOf(error: unknown): unknown {
  if (error === null || typeof error !== 'object') return undefined;
  return Object.fromEntries(Object.entries(error))['code'];
}

function cookieHeader(values: readonly string[]): string {
  return values
    .map((value) => (value.split(';')[0] ?? '').trim())
    .filter((value) => value !== '' && !value.endsWith('='))
    .join('; ');
}

const database = await createDisposableDatabase();
const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-operator-test-'));
const tokenFile = join(directory, 'operator_token');
const operatorToken = `operator-${randomUUID()}-${randomUUID()}`;
await writeFile(tokenFile, `${operatorToken}\n`);
const portal = 'https://billing.example.test/portal';
const baseEnvironment = {
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: directory,
  TIDYNOTEBOOK_AUTH_SECRET: 'operator-test-secret-0123456789abcdef',
  TIDYNOTEBOOK_ADDITIONAL_ORIGINS: 'http://localhost',
  TIDYNOTEBOOK_LOG_LEVEL: 'silent',
  RAILWAY_REPLICA_ID: 'operator-test-replica',
  RAILWAY_DEPLOYMENT_ID: 'operator-test-deployment',
  TIDYNOTEBOOK_BUILD_COMMIT: 'a'.repeat(40),
  TIDYNOTEBOOK_MAX_BODY_BYTES: '8388608',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  // Each check makes accounts, so the attempt limit stays out of the way.
  TIDYNOTEBOOK_RATE_LIMIT_MAX: '10000',
};
// The secret reaches this server through its file, as Compose gives it, and
// the limited server below through its variable, as a platform with no file
// gives it (record 0207).
const app = await createApp(
  loadServerConfig(
    await loadProtectedEnvironment({
      ...baseEnvironment,
      TIDYNOTEBOOK_OPERATOR_TOKEN_FILE: tokenFile,
      TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: portal,
    }),
  ),
);
await app.listen({ host: '127.0.0.1', port: 0 });
const offApp = await createApp(loadServerConfig(baseEnvironment));
await offApp.listen({ host: '127.0.0.1', port: 0 });
// The bound of failed tokens, with a limit that a check can reach.
const limitedApp = await createApp(
  loadServerConfig({
    ...baseEnvironment,
    TIDYNOTEBOOK_RATE_LIMIT_MAX: '10',
    TIDYNOTEBOOK_OPERATOR_TOKEN: operatorToken,
  }),
);
await limitedApp.listen({ host: '127.0.0.1', port: 0 });

function baseOf(server: typeof app): string {
  const address: string | AddressInfo | null = server.server.address();
  if (address === null || typeof address === 'string')
    throw new Error('The test server did not bind a TCP port.');
  return `http://127.0.0.1:${String(address.port)}`;
}
const baseUrl = baseOf(app);
const offUrl = baseOf(offApp);
const limitedUrl = baseOf(limitedApp);
configureClient(baseUrl, undefined);
const origin = { origin: 'http://127.0.0.1' };
const operator = { authorization: `Bearer ${operatorToken}` };

const created = await createOwner({
  headers: origin,
  body: { email: 'owner@notes.invalid', password: 'owner-password-123456' },
});
assert.equal(responseOf(created.response).status, 201);
const admin = {
  ...origin,
  cookie: cookieHeader(responseOf(created.response).headers.getSetCookie()),
};

/** Invites and registers one member, and answers its session. */
async function member(
  signal: AbortSignal | null = null,
  name?: string,
): Promise<{
  email: string;
  headers: { origin: string; cookie: string };
  accountId: string;
}> {
  const email = `member-${randomUUID()}@notes.invalid`;
  const made = await createInvitation({
    headers: admin,
    body: { email },
    signal,
  });
  const token = new URL(made.data?.link ?? 'http://x/').hash.slice(1);
  const register = () =>
    registerAccount({
      headers: origin,
      body: {
        invitation: token,
        password: 'member-password-123456',
        ...(name === undefined ? {} : { name }),
      },
      signal,
    });
  let registered = await register();
  // A busy CI runner can pass the one second database limit while several
  // members register at once. The server then answers the retryable
  // storage_unavailable, and a client registers again.
  for (
    let retries = 0;
    retries < 3 &&
    responseOf(registered.response).status === 503 &&
    registered.error?.code === 'storage_unavailable';
    retries += 1
  )
    registered = await register();
  assert.equal(responseOf(registered.response).status, 201);
  const headers = {
    ...origin,
    cookie: cookieHeader(
      responseOf(registered.response).headers.getSetCookie(),
    ),
  };
  const account = await getAccount({ headers, signal });
  return { email, headers, accountId: account.data?.accountId ?? '' };
}

type PlanObservation = {
  readonly view: HostedPlanView | null;
  readonly settingUp: boolean;
};

/** Observes the hosted plan of a session as the plan settings of the web app do. */
function observedPlans(
  url: string,
  headers: { origin: string; cookie: string },
): {
  readonly next: () => Promise<PlanObservation>;
  readonly waiting: () => number;
  readonly reads: () => number;
  /** Settles when the last read has settled, before the observer sees it. */
  readonly settled: () => Promise<void>;
  readonly stop: () => void;
} {
  const ready: PlanObservation[] = [];
  const waiters: ((observation: PlanObservation) => void)[] = [];
  let reads = 0;
  let last: Promise<unknown> = Promise.resolve();
  const stop = observeHostedPlan(
    async (signal) => {
      reads += 1;
      const read = getHostedPlan({ baseUrl: url, headers, signal });
      last = read;
      return (await read).data ?? null;
    },
    (observation) => {
      const waiter = waiters.shift();
      if (waiter === undefined) ready.push(observation);
      else waiter(observation);
    },
    true,
  );
  return {
    next: () => {
      const observation = ready.shift();
      return observation === undefined
        ? new Promise((resolve) => waiters.push(resolve))
        : Promise.resolve(observation);
    },
    waiting: () => ready.length,
    reads: () => reads,
    settled: () =>
      last.then(
        () => undefined,
        () => undefined,
      ),
    stop,
  };
}

await test('an installation with no token file answers operator_off', async () => {
  const someone = await member();
  const calls = [
    findOperatorAccount({
      baseUrl: offUrl,
      headers: operator,
      query: { address: someone.email },
    }),
    readOperatorAccount({
      baseUrl: offUrl,
      headers: operator,
      path: { accountId: someone.accountId },
    }),
    readOperatorAccountSeats({
      baseUrl: offUrl,
      headers: operator,
      path: { accountId: someone.accountId },
    }),
    readOperatorTotals({ baseUrl: offUrl, headers: operator }),
    listOperatorAccountEvents({ baseUrl: offUrl, headers: operator }),
    recordOperatorAnalyticsEvent({
      baseUrl: offUrl,
      headers: operator,
      path: { accountId: someone.accountId },
      body: {
        key: 'started:sub_1',
        at: '2026-12-08T09:00:00.000Z',
        name: 'subscription.payment_failed',
        properties: { plan: 'pro' },
      },
    }),
    redeemAccountHandoff({
      baseUrl: offUrl,
      headers: operator,
      body: { token: 'a'.repeat(43) },
    }),
  ];
  for (const call of await Promise.all(calls)) {
    assert.equal(responseOf(call.response).status, 404);
    assert.equal(codeOf(call.error), 'operator_off');
  }
  // The account that the installation has shows no portal either.
  const account = await getAccount({
    baseUrl: offUrl,
    headers: someone.headers,
  });
  assert.equal(account.data?.accountPortal, false);
  const opened = await openAccountPortal({
    baseUrl: offUrl,
    headers: someone.headers,
    body: { path: '/' },
  });
  assert.equal(responseOf(opened.response).status, 404);
});

await test('the operator finds an account and reads its controls and usage', async () => {
  const someone = await member();
  const found = await findOperatorAccount({
    headers: operator,
    query: { address: someone.email.toUpperCase() },
  });
  assert.equal(found.error, undefined, JSON.stringify(found.error));
  assert.equal(found.data?.accountId, someone.accountId);
  assert.equal(found.data?.email, someone.email);
  assert.deepEqual(found.data?.controls.features, {
    teams: true,
    collaboration: true,
  });
  assert.equal(found.data?.controls.standing, 'active');
  assert.equal(found.data?.controls.textLimitBytes, null);
  assert.equal(found.data?.usage.month, new Date().toISOString().slice(0, 7));
  assert.ok((found.data?.usage.textBytes ?? 0) > 0, 'the welcome note');
  // The answer names no workspace, no note and no link of the account.
  assert.deepEqual(Object.keys(found.data ?? {}).sort(), [
    'accountId',
    'controls',
    'createdAt',
    'email',
    'role',
    'state',
    'usage',
  ]);
  const missing = await findOperatorAccount({
    headers: operator,
    query: { address: 'nobody@notes.invalid' },
  });
  assert.equal(responseOf(missing.response).status, 404);
  assert.equal(codeOf(missing.error), 'not_found');
});

await test('find, read and control writes answer the installation role', async () => {
  const someone = await member();
  const owner = await getAccount({ headers: admin });
  for (const account of [
    { accountId: someone.accountId, email: someone.email, role: 'member' },
    {
      accountId: owner.data?.accountId ?? '',
      email: 'owner@notes.invalid',
      role: 'administrator',
    },
  ]) {
    const found = await findOperatorAccount({
      headers: operator,
      query: { address: account.email },
    });
    assert.equal(found.error, undefined, JSON.stringify(found.error));
    assert.equal(found.data?.role, account.role);
    const read = await readOperatorAccount({
      headers: operator,
      path: { accountId: account.accountId },
    });
    assert.equal(read.error, undefined, JSON.stringify(read.error));
    assert.equal(read.data?.role, account.role);
    const written = await setOperatorAccountControls({
      headers: operator,
      path: { accountId: account.accountId },
      body: {
        revision: read.data?.controls.revision ?? 0,
        features: { teams: true, collaboration: true },
      },
    });
    assert.equal(written.error, undefined, JSON.stringify(written.error));
    assert.equal(written.data?.role, account.role);
    assert.equal(written.data?.controls.standing, 'active');
  }
});

await test('a control write with an old revision answers controls_changed and changes nothing', async () => {
  const someone = await member();
  const read = await readOperatorAccount({
    headers: operator,
    path: { accountId: someone.accountId },
  });
  const revision = read.data?.controls.revision ?? 0;
  const locked = await setOperatorAccountControls({
    headers: operator,
    path: { accountId: someone.accountId },
    body: {
      revision,
      standing: 'locked',
      removalAt: '2030-01-01T00:00:00.000Z',
      textLimitBytes: 2_000_000_000,
    },
  });
  assert.equal(locked.error, undefined, JSON.stringify(locked.error));
  assert.equal(locked.data?.controls.revision, revision + 1);
  assert.equal(locked.data?.controls.standing, 'locked');
  // A retried activation that read the first revision arrives after it.
  const stale = await setOperatorAccountControls({
    headers: operator,
    path: { accountId: someone.accountId },
    body: { revision, standing: 'active' },
  });
  assert.equal(responseOf(stale.response).status, 409);
  assert.equal(codeOf(stale.error), 'controls_changed');
  const after = await readOperatorAccount({
    headers: operator,
    path: { accountId: someone.accountId },
  });
  assert.deepEqual(after.data?.controls, locked.data?.controls);
  // The account reads its own controls too.
  const own = await getAccount({ headers: someone.headers });
  assert.equal(own.data?.controls.standing, 'locked');
});

await test('an administrator is never locked', async () => {
  const owner = await getAccount({ headers: admin });
  const accountId = owner.data?.accountId ?? '';
  const read = await readOperatorAccount({
    headers: operator,
    path: { accountId },
  });
  const refused = await setOperatorAccountControls({
    headers: operator,
    path: { accountId },
    body: { revision: read.data?.controls.revision ?? 0, standing: 'locked' },
  });
  assert.equal(responseOf(refused.response).status, 403);
  assert.equal(codeOf(refused.error), 'forbidden');
  const after = await readOperatorAccount({
    headers: operator,
    path: { accountId },
  });
  assert.equal(after.error, undefined, JSON.stringify(after.error));
  assert.deepEqual(after.data?.controls, read.data?.controls);
  assert.equal(after.data?.controls.standing, 'active');
  // The last administrator is not removed either.
  const removal = await removeOperatorAccount({
    headers: operator,
    path: { accountId },
  });
  assert.equal(responseOf(removal.response).status, 409);
  assert.equal(codeOf(removal.error), 'last_administrator');
});

await test('a handoff works once and expires', async () => {
  const someone = await member();
  const account = await getAccount({ headers: someone.headers });
  assert.equal(account.data?.accountPortal, true);
  const opened = await openAccountPortal({
    headers: someone.headers,
    body: { path: '/plans' },
  });
  assert.equal(opened.error, undefined, JSON.stringify(opened.error));
  const url = new URL(opened.data?.url ?? 'http://x/');
  assert.equal(`${url.origin}${url.pathname}`, `${portal}/plans`);
  const token = url.searchParams.get('token') ?? '';
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  // Only the digest of the token is at rest.
  const setup = await openSession(database.migrationUrl);
  try {
    const stored = await setup.query<{ token_digest: string }>(
      'select token_digest from account_handoffs where account_id = $1',
      [someone.accountId],
    );
    assert.equal(stored.length, 1);
    assert.notEqual(stored[0]?.token_digest, token);
  } finally {
    await setup.close();
  }
  const redeemed = await redeemAccountHandoff({
    headers: operator,
    body: { token },
  });
  assert.deepEqual(redeemed.data, {
    accountId: someone.accountId,
    email: someone.email,
  });
  const again = await redeemAccountHandoff({
    headers: operator,
    body: { token },
  });
  assert.equal(responseOf(again.response).status, 404);
  assert.equal(codeOf(again.error), 'not_found');
  // A second handoff passes its life of 60 seconds before the portal asks.
  const late = await openAccountPortal({
    headers: someone.headers,
    body: { path: '/' },
  });
  const lateToken =
    new URL(late.data?.url ?? 'http://x/').searchParams.get('token') ?? '';
  const expire = await openSession(database.migrationUrl);
  try {
    await expire.query(
      `update account_handoffs set expires_at = now() - interval '1 second'
        where account_id = $1 and used_at is null`,
      [someone.accountId],
    );
  } finally {
    await expire.close();
  }
  const expired = await redeemAccountHandoff({
    headers: operator,
    body: { token: lateToken },
  });
  assert.equal(responseOf(expired.response).status, 404);
  assert.equal(codeOf(expired.error), 'not_found');
});

/** Follows the served feed until the member calls end and the feed is empty. */
async function memberEvents(
  cursor: number,
  makeMember = member,
  readPage = async (after: number, signal: AbortSignal) => {
    const page = await listOperatorAccountEvents({
      headers: operator,
      query: { after, limit: 3 },
      signal,
    });
    assert.equal(responseOf(page.response).status, 200);
    assert.ok(page.data);
    return page.data;
  },
) {
  const seen: { cursor: number; accountId: string; kind: string }[] = [];
  let writing = true;
  const signal = AbortSignal.timeout(10_000);
  // A reader follows the cursor while accounts are made at the same time. A
  // cursor that a later commit could pass would leave a hole in what it saw.
  const reader = (async () => {
    for (let pages = 0; pages < 1000; pages += 1) {
      signal.throwIfAborted();
      const page = await readPage(cursor, signal);
      for (const event of page.events) seen.push(event);
      cursor = page.cursor;
      if (!writing && page.events.length === 0) return;
    }
    throw new Error('The event reader did not reach the end of the feed.');
  })();
  // Handle a reader failure at once. Its cleanup must not replace a member
  // failure, but a successful writer must still report a failed reader.
  const stoppedReader = reader.catch(() => {});
  const writers = Array.from({ length: 6 }, () => makeMember(signal));
  let made;
  try {
    made = await Promise.all(writers);
  } finally {
    writing = false;
    await Promise.allSettled(writers);
    await stoppedReader;
  }
  await reader;
  return { made, seen };
}

await test('a rejected member call waits for pending members and keeps the first failure', async () => {
  const failure = new Error('The first member call failed.');
  const laterFailure = new Error('The pending member call also failed.');
  const pending = Promise.withResolvers<void>();
  let calls = 0;
  let activeMembers = 0;
  let exited = false;
  const result = memberEvents(
    0,
    async () => {
      const index = calls++;
      if (index === 0) throw failure;
      if (index === 1) {
        activeMembers += 1;
        try {
          await pending.promise;
          throw laterFailure;
        } finally {
          activeMembers -= 1;
        }
      }
      return { email: '', headers: { origin: '', cookie: '' }, accountId: '' };
    },
    (cursor) => Promise.resolve({ cursor, events: [] }),
  ).then(
    () => {
      exited = true;
      return undefined;
    },
    (error: unknown) => {
      exited = true;
      return error;
    },
  );
  try {
    await setImmediate();
    assert.equal(calls, 6);
    assert.equal(activeMembers, 1);
    assert.equal(exited, false);
    pending.resolve();
    assert.equal(await result, failure);
    assert.equal(activeMembers, 0);
  } finally {
    // Release the pending member even when the old cleanup fails this check.
    pending.resolve();
    await result;
  }
});

for (const readerFails of [false, true]) {
  await test(`a rejected member call stops the event reader and keeps its failure (${readerFails ? 'failed read' : 'empty feed'})`, async () => {
    const failure = new Error('One member call failed.');
    const firstRead = Promise.withResolvers<void>();
    let calls = 0;
    let reads = 0;
    let activeReads = 0;
    await assert.rejects(
      memberEvents(
        0,
        async () => {
          const index = calls++;
          await firstRead.promise;
          if (index === 3) throw failure;
          return {
            email: '',
            headers: { origin: '', cookie: '' },
            accountId: '',
          };
        },
        async (cursor) => {
          reads += 1;
          // This guard also stops the old reader when the regression fails.
          if (reads > 8) throw new Error('The reader still runs.');
          activeReads += 1;
          try {
            firstRead.resolve();
            await setImmediate();
            if (readerFails) throw new Error('The read also failed.');
            return { cursor, events: [] };
          } finally {
            activeReads -= 1;
          }
        },
      ),
      (error: unknown) => error === failure,
    );
    assert.equal(calls, 6);
    assert.equal(activeReads, 0);
    assert.equal(reads, 1);
  });
}

await test('an event reader that never reaches an empty page fails at its bound', async () => {
  let reads = 0;
  await assert.rejects(
    memberEvents(
      0,
      () =>
        Promise.resolve({
          email: '',
          headers: { origin: '', cookie: '' },
          accountId: '',
        }),
      (cursor) => {
        reads += 1;
        // An unbounded old reader must also end when this regression fails.
        if (reads > 1000) throw new Error('The reader passed its bound.');
        return Promise.resolve({
          cursor: cursor + 1,
          events: [
            {
              cursor: cursor + 1,
              accountId: '',
              kind: 'made' as const,
              occurredAt: '',
            },
          ],
        });
      },
    ),
    { message: 'The event reader did not reach the end of the feed.' },
  );
  assert.equal(reads, 1000);
});

await test('the event cursor misses no event', async () => {
  const start = await listOperatorAccountEvents({
    headers: operator,
    query: { after: 0, limit: 500 },
  });
  const { made, seen } = await memberEvents(start.data?.cursor ?? 0);
  const everything = await listOperatorAccountEvents({
    headers: operator,
    query: { after: start.data?.cursor ?? 0, limit: 500 },
  });
  assert.deepEqual(seen, everything.data?.events);
  const cursors = seen.map((event) => event.cursor);
  assert.deepEqual(
    cursors,
    cursors.map((_, index) => (cursors[0] ?? 0) + index),
  );
  for (const someone of made)
    assert.deepEqual(
      seen
        .filter((event) => event.accountId === someone.accountId)
        .map((event) => event.kind),
      // This installation has no mail, so an invitation shows its link and
      // no message proves the address: the account is made, not verified.
      ['made'],
    );
});

await test('the operator removes an account and the removal is an event', async () => {
  const someone = await member();
  const before = await listOperatorAccountEvents({
    headers: operator,
    query: { after: 0, limit: 500 },
  });
  const removed = await removeOperatorAccount({
    headers: operator,
    path: { accountId: someone.accountId },
  });
  assert.deepEqual(removed.data, { removed: true });
  const read = await readOperatorAccount({
    headers: operator,
    path: { accountId: someone.accountId },
  });
  assert.equal(responseOf(read.response).status, 404);
  const events = await listOperatorAccountEvents({
    headers: operator,
    query: { after: before.data?.cursor ?? 0 },
  });
  assert.deepEqual(
    events.data?.events.map((event) => [event.accountId, event.kind]),
    [[someone.accountId, 'removed']],
  );
});

await test('a billing analytics event answers 204 and a malformed one answers 400', async () => {
  const someone = await member();
  const accepted = await recordOperatorAnalyticsEvent({
    headers: operator,
    path: { accountId: someone.accountId },
    body: {
      key: 'started:sub_1',
      at: '2026-12-08T09:00:00.000Z',
      name: 'subscription.started',
      properties: { plan: 'pro', interval: 'year', seats: 2 },
    },
  });
  assert.equal(responseOf(accepted.response).status, 204);
  // An event that the catalog does not hold gets the same answer, so the
  // answer never tells the analytics choice of the account.
  const dropped = await recordOperatorAnalyticsEvent({
    headers: operator,
    path: { accountId: someone.accountId },
    body: {
      key: 'other',
      at: '2026-12-08T09:00:00.000Z',
      name: 'account.signed_in',
      properties: {},
    },
  });
  assert.equal(responseOf(dropped.response).status, 204);
  const malformed = await recordOperatorAnalyticsEvent({
    headers: operator,
    path: { accountId: someone.accountId },
    body: {
      key: 'has spaces',
      at: 'yesterday',
      name: 'subscription.started',
      properties: { email: 'person@notes.invalid' },
    },
  });
  assert.equal(responseOf(malformed.response).status, 400);
  const anonymous = await recordOperatorAnalyticsEvent({
    path: { accountId: someone.accountId },
    body: {
      key: 'started:sub_1',
      at: '2026-12-08T09:00:00.000Z',
      name: 'subscription.started',
      properties: { plan: 'pro', interval: 'year', seats: 2 },
    },
  });
  assert.equal(responseOf(anonymous.response).status, 401);
});

await test('the totals of a month read zero until a count is written', async () => {
  const totals = await readOperatorTotals({
    headers: operator,
    query: { month: '2026-10' },
  });
  assert.deepEqual(totals.data, {
    month: '2026-10',
    publishedTransferBytes: 0,
    downloadBytes: 0,
    objectWrites: 0,
    objectReads: 0,
  });
  const current = await readOperatorTotals({ headers: operator });
  assert.equal(current.data?.month, new Date().toISOString().slice(0, 7));
});

await test('the operator token reaches no note and a session reaches no operator operation', async () => {
  // The token is no session, so an operation of a workspace refuses it.
  const workspaces = await listWorkspaces({ headers: operator });
  assert.equal(responseOf(workspaces.response).status, 401);
  // A session is no operator token.
  const someone = await member();
  const asPerson = await readOperatorAccount({
    headers: someone.headers,
    path: { accountId: someone.accountId },
  });
  assert.equal(responseOf(asPerson.response).status, 401);
});

await test('an operator operation answers an internal host, and a normal one does not', async () => {
  const internal = await app.inject({
    method: 'GET',
    url: '/api/operator/totals',
    headers: { host: 'core.railway.internal:8080', ...operator },
  });
  assert.equal(internal.statusCode, 200);
  assert.equal(internal.headers['set-cookie'], undefined);
  const normal = await app.inject({
    method: 'GET',
    url: '/api/account',
    headers: { host: 'core.railway.internal:8080' },
  });
  assert.equal(normal.statusCode, 400);
  assert.equal(normal.json<{ code: string }>().code, 'host_not_allowed');
});

await test('a wrong or missing token changes nothing, and the failures are bounded', async () => {
  const someone = await member();
  const read = await readOperatorAccount({
    baseUrl: limitedUrl,
    headers: operator,
    path: { accountId: someone.accountId },
  });
  const revision = read.data?.controls.revision ?? 0;
  for (const headers of [
    {},
    { authorization: 'Bearer wrong-token-of-the-right-shape-0123' },
    { authorization: `Bearer ${operatorToken}x` },
    { authorization: operatorToken },
    { authorization: `Basic ${operatorToken}` },
  ]) {
    const refused = await setOperatorAccountControls({
      baseUrl: limitedUrl,
      headers,
      path: { accountId: someone.accountId },
      body: { revision, standing: 'locked' },
    });
    assert.equal(responseOf(refused.response).status, 401);
  }
  // The counter is the one of the installation, which every process shares,
  // so the failures of the checks above count too. The limit of this
  // installation is ten failures in one window: the next failures reach it,
  // and the answer of a wrong token turns to the attempt limit.
  const statuses: number[] = [];
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const refused = await readOperatorAccount({
      baseUrl: limitedUrl,
      headers: { authorization: 'Bearer another-wrong-token-0123456789' },
      path: { accountId: someone.accountId },
    });
    statuses.push(responseOf(refused.response).status);
  }
  const first429 = statuses.indexOf(429);
  assert.ok(first429 > 0, statuses.join());
  assert.ok(
    statuses.every(
      (status, index) => status === (index < first429 ? 401 : 429),
    ),
    statuses.join(),
  );
  // The right token still passes, so wrong tokens from an address that the
  // service shares never lock the service out.
  const allowed = await readOperatorAccount({
    baseUrl: limitedUrl,
    headers: operator,
    path: { accountId: someone.accountId },
  });
  assert.equal(responseOf(allowed.response).status, 200);
  // Nothing changed.
  const setup = await openSession(database.migrationUrl);
  try {
    const rows = await setup.query<{ standing: string; revision: string }>(
      `select standing::text as standing, controls_revision::text as revision
         from accounts where id = $1`,
      [someone.accountId],
    );
    assert.deepEqual(rows, [
      { standing: 'active', revision: String(revision) },
    ]);
  } finally {
    await setup.close();
  }
});

await test('seat usage counts distinct members and open reservations across the owner workspaces', async () => {
  const owner = await member();
  const casey = await member(null, 'Casey');
  const sam = await member(null, 'Sam');
  const first = await createWorkspace({
    headers: owner.headers,
    body: { name: 'First shared workspace' },
  });
  assert.ok(first.data, JSON.stringify(first.error));
  const second = await createWorkspace({
    headers: owner.headers,
    body: { name: 'Second shared workspace' },
  });
  assert.ok(second.data, JSON.stringify(second.error));
  const firstId = first.data.workspaceId;
  const secondId = second.data.workspaceId;

  async function invite(workspaceId: string, email: string) {
    const result = await createWorkspaceInvites({
      path: { workspaceId },
      headers: owner.headers,
      body: { emails: [email], role: 'editor' },
    });
    const invitationId = result.data?.results[0]?.invitationId;
    assert.ok(invitationId, JSON.stringify(result.error));
    return invitationId;
  }

  for (const [workspaceId, person] of [
    [firstId, casey],
    [secondId, casey],
    [secondId, sam],
  ] as const) {
    const accepted = await acceptWorkspaceInvite({
      path: { invitationId: await invite(workspaceId, person.email) },
      headers: person.headers,
    });
    assert.ok(accepted.data, JSON.stringify(accepted.error));
  }

  const reservedEmail = 'reserved@notes.invalid';
  const early = await invite(firstId, reservedEmail);
  const late = await invite(secondId, reservedEmail);
  const expired = await invite(firstId, 'expired@notes.invalid');
  await invite(firstId, sam.email);

  const earliestJoin = '2025-01-01T00:00:00.000Z';
  const laterJoin = '2025-01-02T00:00:00.000Z';
  const expiry = new Date(Date.now() + 86_400_000).toISOString();
  const laterExpiry = new Date(Date.now() + 172_800_000).toISOString();
  const seed = await openSession(database.migrationUrl);
  try {
    await seed.query(
      'UPDATE memberships SET created_at = $1 WHERE workspace_id = $2 AND account_id = $3',
      [earliestJoin, secondId, casey.accountId],
    );
    await seed.query(
      'UPDATE memberships SET created_at = $1 WHERE workspace_id = $2 AND account_id = $3',
      [laterJoin, secondId, sam.accountId],
    );
    await seed.query(
      `UPDATE workspace_invitations SET expires_at = CASE id
         WHEN $1 THEN $2::timestamptz WHEN $3 THEN $4::timestamptz
         ELSE now() - interval '1 hour' END
         WHERE id IN ($1, $3, $5)`,
      [early, expiry, late, laterExpiry, expired],
    );
  } finally {
    await seed.close();
  }

  const path = { accountId: owner.accountId };
  const expected = {
    memberLimit: null,
    membersUsed: 2,
    pendingInvites: 1,
    members: [
      {
        accountId: casey.accountId,
        email: casey.email,
        name: 'Casey',
        since: earliestJoin,
      },
      {
        accountId: sam.accountId,
        email: sam.email,
        name: 'Sam',
        since: laterJoin,
      },
    ],
    invites: [
      { email: reservedEmail, expiresAt: expiry, workspaceId: firstId },
    ],
  };
  const unlimited = await readOperatorAccountSeats({ path, headers: operator });
  assert.equal(
    responseOf(unlimited.response).status,
    200,
    JSON.stringify(unlimited.error),
  );
  assert.deepEqual(unlimited.data, expected);

  const controls = await readOperatorAccount({ path, headers: operator });
  assert.ok(controls.data, JSON.stringify(controls.error));
  const limited = await setOperatorAccountControls({
    path,
    headers: operator,
    body: { revision: controls.data.controls.revision, memberLimit: 5 },
  });
  assert.ok(limited.data, JSON.stringify(limited.error));
  const usage = await readOperatorAccountSeats({ path, headers: operator });
  assert.equal(
    responseOf(usage.response).status,
    200,
    JSON.stringify(usage.error),
  );
  assert.deepEqual(usage.data, { ...expected, memberLimit: 5 });
  const roster = await listWorkspaceMembers({
    headers: owner.headers,
    path: { workspaceId: firstId },
  });
  assert.deepEqual(roster.data?.seats, {
    memberLimit: 5,
    membersUsed: expected.membersUsed,
    pendingInvites: expected.pendingInvites,
    freePlaces: 2,
  });
  const unauthenticated = await readOperatorAccountSeats({
    path,
    headers: owner.headers,
  });
  assert.equal(responseOf(unauthenticated.response).status, 401);
});

await test('seat usage distinguishes an account without workspaces from a missing account', async () => {
  const accountId = randomUUID();
  const seed = await openSession(database.migrationUrl);
  try {
    await seed.query(
      'INSERT INTO accounts (id, member_limit, limit_bytes) VALUES ($1, 4, 1048576)',
      [accountId],
    );
  } finally {
    await seed.close();
  }
  const empty = await readOperatorAccountSeats({
    path: { accountId },
    headers: operator,
  });
  assert.equal(
    responseOf(empty.response).status,
    200,
    JSON.stringify(empty.error),
  );
  assert.deepEqual(empty.data, {
    memberLimit: 4,
    membersUsed: 0,
    pendingInvites: 0,
    members: [],
    invites: [],
  });
  const missing = await readOperatorAccountSeats({
    path: { accountId: randomUUID() },
    headers: operator,
  });
  assert.equal(responseOf(missing.response).status, 404);
  assert.equal(codeOf(missing.error), 'not_found');
});

await test('the owner identity used for the operator seat read cannot write', async () => {
  const owner = await member();
  const seed = await openSession(database.migrationUrl);
  const store = openIdentityStore(database.runtimeUrl);
  try {
    const [original] = await seed.query<{ definition: string }>(
      "SELECT pg_get_functiondef('notesapp_workspace_seat_preview(uuid,text[],boolean)'::regprocedure) AS definition",
    );
    assert.ok(original);
    try {
      await seed.query(`
        CREATE OR REPLACE FUNCTION public.notesapp_workspace_seat_preview(
          p_workspace uuid, p_emails text[], p_lock boolean
        ) RETURNS TABLE(member_limit integer, members_used integer, pending_invites integer, additional_places integer)
        LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
        BEGIN
          UPDATE public.accounts SET member_limit = 8 WHERE id = public.notesapp_current_account();
          RETURN QUERY SELECT 8, 0, 0, 0;
        END $$`);
      await assert.rejects(store.operatorSeatUsage(owner.accountId), {
        code: readOnlyTransactionCode,
      });
    } finally {
      await seed.query(original.definition);
    }
    const usage = await store.operatorSeatUsage(owner.accountId);
    assert.equal(usage?.memberLimit, null);
  } finally {
    await Promise.all([store.close(), seed.close()]);
  }
});

await test('the operator API reports temporary database resource failure', async () => {
  const seed = await openSession(database.migrationUrl);
  try {
    const [original] = await seed.query<{ definition: string }>(
      "select pg_get_functiondef('notesapp_operator_totals(date)'::regprocedure) as definition",
    );
    assert.ok(original);
    try {
      await seed.query(`
        create or replace function public.notesapp_operator_totals(p_month date)
        returns table(published_transfer_bytes bigint, download_bytes bigint,
          object_writes bigint, object_reads bigint)
        language plpgsql as $$
        begin
          raise exception 'test database failure' using errcode = '53300';
        end $$`);
      const result = await readOperatorTotals({ headers: operator });
      const response = responseOf(result.response);
      assert.equal(response.status, 503);
      assert.match(
        response.headers.get('content-type') ?? '',
        /^application\/problem\+json/,
      );
      assert.equal(result.error?.status, 503);
      assert.equal(result.error?.code, 'storage_unavailable');
      assert.equal(
        result.error?.requestId,
        response.headers.get('x-request-id'),
      );
      assert.doesNotMatch(
        JSON.stringify(result.error),
        /53300|test database failure/,
      );
    } finally {
      await seed.query(original.definition);
    }
    const recovered = await readOperatorTotals({ headers: operator });
    assert.equal(responseOf(recovered.response).status, 200);
  } finally {
    await seed.close();
  }
});

await test('a scheduled lock refused during cutover answers 403 and preserves the controls', async () => {
  const someone = await member();
  const path = { accountId: someone.accountId };
  const before = await readOperatorAccount({ headers: operator, path });
  assert.ok(before.data);
  const identity = openIdentityStore(database.runtimeUrl);
  try {
    await identity.disableScheduledAccountRemoval();
    const rejected = await setOperatorAccountControls({
      headers: operator,
      path,
      body: {
        revision: before.data.controls.revision,
        standing: 'locked',
        removalAt: '2030-01-01T00:00:00.000Z',
      },
    });
    assert.equal(responseOf(rejected.response).status, 403);
    assert.equal(codeOf(rejected.error), 'scheduled_removal_disabled');
    const after = await readOperatorAccount({ headers: operator, path });
    assert.deepEqual(after.data?.controls, before.data.controls);
  } finally {
    await identity.close();
  }
});

await test('the hosted plan is private, revision-bound, and independent of its display flag', async () => {
  const someone = await member();
  const path = { accountId: someone.accountId };
  const hosted = await createApp({
    ...loadServerConfig({
      ...baseEnvironment,
      TIDYNOTEBOOK_OPERATOR_TOKEN: operatorToken,
      TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: portal,
    }),
    hostedPlanDisplay: true,
  });
  await hosted.listen({ host: '127.0.0.1', port: 0 });
  const hostedUrl = baseOf(hosted);
  try {
    const initial = await getAccount({
      baseUrl: hostedUrl,
      headers: someone.headers,
    });
    assert.equal(initial.data?.hostedPlan?.id, 'unavailable');
    assert.equal(
      (await getAccount({ headers: someone.headers })).data?.hostedPlan,
      undefined,
    );
    assert.equal(
      (await getHostedPlan({ headers: someone.headers })).response?.status,
      404,
    );
    assert.equal(
      (await getHostedPlan({ baseUrl: hostedUrl })).response?.status,
      401,
    );
    assert.equal(
      (await getHostedPlan({ headers: admin })).response?.status,
      404,
    );
    await listWorkspaces({ headers: admin });
    const owner = await getAccount({ headers: admin });
    assert.ok(owner.data);
    assert.equal(owner.data.hostedPlan, undefined);
    const ownerPath = { accountId: owner.data.accountId };
    const customLimit = 3_750_000_000;
    const ownerControls = await setOperatorAccountControls({
      headers: operator,
      path: ownerPath,
      body: { revision: owner.data.controls.revision, limitBytes: customLimit },
    });
    assert.ok(ownerControls.data);
    const ownerAccount = await getAccount({
      baseUrl: hostedUrl,
      headers: admin,
    });
    assert.deepEqual(ownerAccount.data?.hostedPlan, {
      id: 'manual',
      canUpgrade: false,
    });
    const ownerPlan = await getHostedPlan({
      baseUrl: hostedUrl,
      headers: admin,
    });
    assert.deepEqual(ownerPlan.data?.plan, {
      id: 'manual',
      state: 'active',
      actions: [],
    });
    assert.deepEqual(ownerPlan.data?.storage, {
      usedBytes: ownerControls.data.usage.usedBytes,
      limitBytes: customLimit,
    });
    assert.equal(ownerPlan.data?.textBytes, ownerControls.data.usage.textBytes);
    assert.ok(ownerControls.data.usage.textBytes > 0);
    assert.equal(ownerPlan.data?.ownedWorkspaces, 1);
    assert.ok(initial.data);
    await listWorkspaces({ headers: someone.headers });
    const revision = initial.data.controls.revision;
    const receiptHeader = 'Tidy-Notebook-Hosted-Plan-Controls-Source-Revision';
    const before = await readOperatorAccount({ headers: operator, path });
    assert.equal(responseOf(before.response).headers.get(receiptHeader), null);
    const free = {
      id: 'free',
      state: 'active',
      actions: ['upgrade', 'choose_pro'],
      proMonthlyPriceCents: 1000,
    } satisfies import('@tidynotebook/api-client').HostedPlan;

    // The plan settings wait while Billing has not delivered the plan, and
    // show it at the next read after it arrives.
    const observed = observedPlans(hostedUrl, someone.headers);
    const settingUp = await observed.next();
    assert.equal(settingUp.view?.plan, null);
    assert.equal(settingUp.settingUp, true);
    const applied = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        sourceRevision: 10,
        plan: free,
        controls: {
          revision,
          limitBytes: 250_000_000,
          textLimitBytes: 25_000_000,
          planLimits: {
            ownedWorkspaces: 1,
            publishing: false,
            externalReminders: false,
          },
        },
      },
    });
    assert.equal(applied.response?.status, 200);
    assert.equal(applied.data?.controls.revision, revision + 1);
    assert.equal(responseOf(applied.response).headers.get(receiptHeader), '10');
    const details = await getHostedPlan({
      baseUrl: hostedUrl,
      headers: someone.headers,
    });
    assert.equal(details.response?.headers.get('cache-control'), 'no-store');
    assert.deepEqual(details.data?.plan, free);
    assert.deepEqual(details.data?.storage, {
      usedBytes: applied.data?.usage.usedBytes,
      limitBytes: 250_000_000,
    });
    assert.equal(details.data?.textBytes, applied.data?.usage.textBytes);
    assert.ok((details.data?.textBytes ?? 0) > 0);
    assert.equal(details.data?.ownedWorkspaces, 1);
    assert.deepEqual(
      (await getAccount({ baseUrl: hostedUrl, headers: someone.headers })).data
        ?.hostedPlan,
      { id: 'free', canUpgrade: true },
    );
    const delivered = await observed.next();
    observed.stop();
    assert.deepEqual(delivered.view?.plan, free);
    assert.equal(delivered.settingUp, false);
    assert.equal(priceUsd(free.proMonthlyPriceCents), '$10');
    assert.equal(priceUsd(550), '$5.50');
    assert.ok(details.data);
    assert.equal(storagePressure(details.data.storage), 'below');
    // The storage notice has one threshold at 80 % and stops at the limit.
    const limitBytes = 250_000_000;
    for (const [usedBytes, pressure] of [
      [199_999_999, 'below'],
      [200_000_000, 'near'],
      [249_999_999, 'near'],
      [250_000_000, 'full'],
    ] as const)
      assert.equal(storagePressure({ limitBytes, usedBytes }), pressure);
    assert.equal(storagePressure({ limitBytes: 0, usedBytes: 0 }), 'below');

    const stale = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        sourceRevision: 9,
        plan: free,
        controls: { revision: revision + 1, limitBytes: 999_000_000 },
      },
    });
    assert.equal(stale.response?.status, 409);
    assert.equal(codeOf(stale.error), 'controls_changed');
    const untouched = await readOperatorAccount({ headers: operator, path });
    assert.equal(untouched.data?.controls.limitBytes, 250_000_000);
    assert.equal(untouched.data?.controls.revision, revision + 1);
    assert.equal(
      responseOf(untouched.response).headers.get(receiptHeader),
      '10',
    );

    const legacy = await setOperatorAccountControls({
      headers: operator,
      path,
      body: { revision: revision + 1, limitBytes: 300_000_000 },
    });
    assert.equal(legacy.response?.status, 200);
    assert.equal(responseOf(legacy.response).headers.get(receiptHeader), null);
    assert.equal(
      (await getHostedPlan({ baseUrl: hostedUrl, headers: someone.headers }))
        .data?.plan,
      null,
    );

    const displayOnly = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        sourceRevision: 11,
        plan: { ...free, state: 'pending' },
        controls: { revision: revision + 2 },
      },
    });
    assert.equal(displayOnly.response?.status, 200);
    assert.equal(displayOnly.data?.controls.revision, revision + 2);
    assert.equal(displayOnly.data?.controls.limitBytes, 300_000_000);
    const repeated = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        sourceRevision: 11,
        plan: { ...free, state: 'pending' },
        controls: { revision: revision + 2 },
      },
    });
    assert.equal(repeated.response?.status, 200);
    assert.equal(repeated.data?.controls.revision, revision + 2);
    const read = await readOperatorAccount({ headers: operator, path });
    assert.equal(responseOf(read.response).headers.get(receiptHeader), null);

    assert.equal(
      (await getHostedPlan({ baseUrl: hostedUrl, headers: someone.headers }))
        .data?.plan?.state,
      'pending',
    );

    const locked = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        sourceRevision: 12,
        plan: { ...free, state: 'ended' },
        controls: { revision: revision + 2, standing: 'locked' },
      },
    });
    assert.equal(locked.response?.status, 200);
    assert.equal(locked.data?.controls.revision, revision + 3);
    assert.equal(responseOf(locked.response).headers.get(receiptHeader), '12');

    const refresh = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        sourceRevision: 13,
        plan: { ...free, state: 'pending' },
        controls: { revision: revision + 3 },
      },
    });
    assert.equal(refresh.response?.status, 200);
    assert.deepEqual(refresh.data?.controls, locked.data?.controls);
    const afterRefresh = await readOperatorAccount({ headers: operator, path });
    assert.equal(
      responseOf(afterRefresh.response).headers.get(receiptHeader),
      '12',
    );

    const seed = await openSession(database.migrationUrl);
    try {
      // This is the shape of the stored plan before migration 0065.
      const rows = await seed.query(
        `update accounts set hosted_plan = hosted_plan - 'controlsSourceRevision'
         where id = $1 returning id`,
        [someone.accountId],
      );
      assert.equal(rows.length, 1);
    } finally {
      await seed.close();
    }
    const legacyRefresh = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        sourceRevision: 14,
        plan: { ...free, state: 'ended' },
        controls: { revision: revision + 3 },
      },
    });
    assert.equal(legacyRefresh.response?.status, 200);
    const legacyLock = await readOperatorAccount({ headers: operator, path });
    assert.deepEqual(legacyLock.data?.controls, locked.data?.controls);
    assert.equal(
      responseOf(legacyLock.response).headers.get(receiptHeader),
      null,
    );
  } finally {
    await hosted.close();
  }
});

await test(
  'the plan settings stop waiting for Billing after six seconds and do not poll after a failure',
  { timeout: 30_000 },
  async (t) => {
    const someone = await member();
    const hosted = await createApp({
      ...loadServerConfig({
        ...baseEnvironment,
        TIDYNOTEBOOK_OPERATOR_TOKEN: operatorToken,
        TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: portal,
      }),
      hostedPlanDisplay: true,
    });
    await hosted.listen({ host: '127.0.0.1', port: 0 });
    const hostedUrl = baseOf(hosted);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const observers: (() => void)[] = [];
    try {
      const pending = observedPlans(hostedUrl, someone.headers);
      observers.push(pending.stop);
      const settingUp = await pending.next();
      assert.equal(settingUp.view?.plan, null);
      assert.equal(settingUp.settingUp, true);
      // The second read is in flight when the six seconds end, as a read that
      // stalls is. The deadline cancels it and shows the plan that is pending.
      t.mock.timers.tick(1000);
      assert.equal(pending.reads(), 2);
      t.mock.timers.tick(4999);
      assert.equal(pending.waiting(), 0);
      t.mock.timers.tick(1);
      assert.equal(pending.waiting(), 1);
      const timedOut = await pending.next();
      assert.equal(timedOut.view?.plan, null);
      assert.equal(timedOut.settingUp, false);
      await pending.settled();
      await setImmediate();
      t.mock.timers.tick(6000);
      assert.equal(pending.reads(), 2);
      assert.equal(pending.waiting(), 0);

      // Nothing listens on port 1, so the read fails at once.
      const failed = observedPlans('http://127.0.0.1:1', someone.headers);
      observers.push(failed.stop);
      assert.deepEqual(await failed.next(), { view: null, settingUp: false });
      t.mock.timers.tick(6000);
      assert.equal(failed.reads(), 1);
      assert.equal(failed.waiting(), 0);
    } finally {
      for (const stop of observers) stop();
      t.mock.timers.reset();
      await hosted.close();
    }
  },
);

await test('the hosted plan writer epoch fences former workers and legacy writes', async () => {
  const unauthenticatedCapability =
    await readOperatorHostedPlanWriterCapability({
      headers: admin,
    });
  assert.equal(unauthenticatedCapability.response?.status, 401);
  const capability = await readOperatorHostedPlanWriterCapability({
    headers: operator,
  });
  assert.equal(capability.response?.status, 200);
  assert.deepEqual(capability.data, {
    writerFence: 1,
    active: false,
    writerEpoch: null,
    replicaId: 'operator-test-replica',
    deploymentId: 'operator-test-deployment',
    buildCommit: 'a'.repeat(40),
  });
  const someone = await member();
  const path = { accountId: someone.accountId };
  const before = await readOperatorAccount({ headers: operator, path });
  assert.ok(before.data);
  const revision = before.data.controls.revision;
  const plan = {
    id: 'manual',
    state: 'active',
    actions: [],
  } satisfies import('@tidynotebook/api-client').HostedPlan;
  const legacy = await setOperatorHostedPlan({
    headers: operator,
    path,
    body: { sourceRevision: 1, plan, controls: { revision } },
  });
  assert.equal(legacy.response?.status, 200);

  const unauthorized = await claimOperatorHostedPlanWriter({ headers: admin });
  assert.equal(unauthorized.response?.status, 401);
  const first = await claimOperatorHostedPlanWriter({ headers: operator });
  assert.equal(first.response?.status, 200);
  assert.equal(first.data?.writerEpoch, 1);
  const firstEpoch = first.data.writerEpoch;
  const claimedCapability = await readOperatorHostedPlanWriterCapability({
    headers: operator,
  });
  assert.deepEqual(claimedCapability.data, {
    ...capability.data,
    active: true,
    writerEpoch: firstEpoch,
  });
  const receipt = await setOperatorHostedPlan({
    headers: operator,
    path,
    body: {
      writerEpoch: firstEpoch,
      sourceRevision: 2,
      plan,
      controls: { revision, limitBytes: 400_000_000 },
    },
  });
  assert.equal(receipt.response?.status, 200);
  assert.ok(receipt.data);
  const held = receipt.data.controls;

  const receiptHeader = 'Tidy-Notebook-Hosted-Plan-Controls-Source-Revision';
  assert.equal(responseOf(receipt.response).headers.get(receiptHeader), '2');

  const claims = await Promise.all([
    claimOperatorHostedPlanWriter({ headers: operator }),
    claimOperatorHostedPlanWriter({ headers: operator }),
  ]);
  const epochs = claims
    .map((claim) => {
      assert.equal(claim.response?.status, 200);
      assert.ok(claim.data);
      return claim.data.writerEpoch;
    })
    .sort((left, right) => left - right);
  const currentEpoch = firstEpoch + 2;
  assert.deepEqual(epochs, [firstEpoch + 1, currentEpoch]);
  const afterClaim = await readOperatorAccount({ headers: operator, path });
  assert.equal(responseOf(afterClaim.response).headers.get(receiptHeader), '2');
  assert.deepEqual(afterClaim.data?.controls, held);

  const displayOnly = await setOperatorHostedPlan({
    headers: operator,
    path,
    body: {
      writerEpoch: currentEpoch,
      sourceRevision: 3,
      plan,
      controls: { revision: held.revision },
    },
  });
  assert.equal(displayOnly.response?.status, 200);
  assert.equal(
    responseOf(displayOnly.response).headers.get(receiptHeader),
    '2',
  );
  assert.deepEqual(displayOnly.data?.controls, held);
  for (const writerEpoch of [
    undefined,
    firstEpoch,
    currentEpoch - 1,
    currentEpoch + 1,
  ]) {
    const refused = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        ...(writerEpoch === undefined ? {} : { writerEpoch }),
        sourceRevision: 100,
        plan,
        controls: { revision, limitBytes: 900_000_000 },
      },
    });
    assert.equal(refused.response?.status, 409);
    assert.equal(codeOf(refused.error), 'hosted_plan_writer_fenced');
  }
  const staleControls = await setOperatorHostedPlan({
    headers: operator,
    path,
    body: {
      writerEpoch: currentEpoch,
      sourceRevision: 4,
      plan,
      controls: { revision },
    },
  });
  assert.equal(staleControls.response?.status, 409);
  assert.equal(codeOf(staleControls.error), 'controls_changed');
  const current = await readOperatorAccount({ headers: operator, path });
  assert.deepEqual(current.data?.controls, held);
  const written = await setOperatorHostedPlan({
    headers: operator,
    path,
    body: {
      writerEpoch: currentEpoch,
      sourceRevision: 4,
      plan,
      controls: { revision: held.revision, standing: 'locked' },
    },
  });
  assert.equal(written.response?.status, 200);
  assert.ok(written.data);
  assert.equal(written.data.controls.standing, 'locked');

  const former = await openSession(database.migrationUrl);
  try {
    await former.query('begin');
    await former.query("select set_config('notesapp.operator', 'on', true)");
    const legacyWrite = await former.query<{ outcome: string }>(
      `select public.notesapp_set_hosted_plan(
         $1::uuid, $2::bigint, null::public.account_standing, null::timestamptz,
         null::bigint, null::bigint, null::bigint, null::bigint, null::boolean,
         null::boolean, null::integer, null::jsonb, $3::bigint, $4::jsonb
       ) as outcome`,
      [
        someone.accountId,
        written.data.controls.revision,
        101,
        JSON.stringify(plan),
      ],
    );
    assert.deepEqual(legacyWrite, [{ outcome: 'changed' }]);
    // Model a former function that reached its plan update after the controls write.
    await former.query(
      'update accounts set limit_bytes = limit_bytes + 1 where id = $1',
      [someone.accountId],
    );
    await assert.rejects(
      former.query(
        "update accounts set hosted_plan = hosted_plan - 'writerEpoch' where id = $1",
        [someone.accountId],
      ),
      { code: '40001' },
    );
    await former.query('rollback');
  } finally {
    await former.close();
  }
  const after = await readOperatorAccount({ headers: operator, path });
  assert.deepEqual(after.data?.controls, written.data?.controls);
  const reason = 'Restore the previous billing worker';
  const releaseWithoutToken = await releaseOperatorHostedPlanWriter({
    headers: admin,
    body: { writerEpoch: currentEpoch, reason },
  });
  assert.equal(releaseWithoutToken.response?.status, 401);
  const staleRelease = await releaseOperatorHostedPlanWriter({
    headers: operator,
    body: { writerEpoch: firstEpoch, reason },
  });
  assert.equal(staleRelease.response?.status, 409);
  assert.equal(codeOf(staleRelease.error), 'hosted_plan_writer_fenced');
  const missingReason = await app.inject({
    method: 'POST',
    url: '/api/operator/hosted-plan-writer/release',
    headers: operator,
    payload: { writerEpoch: currentEpoch },
  });
  assert.equal(missingReason.statusCode, 400);
  for (const invalidReason of [
    '   ',
    'x'.repeat(501),
    'NUL\0inside',
    'Trailing line break\n',
    'DEL\x7finside',
    'C1\u0085inside',
  ]) {
    const invalidRelease = await releaseOperatorHostedPlanWriter({
      headers: operator,
      body: { writerEpoch: currentEpoch, reason: invalidReason },
    });
    assert.equal(invalidRelease.response?.status, 400);
  }

  const audit = await openSession(database.migrationUrl);
  try {
    await audit.query('begin');
    await audit.query("select set_config('notesapp.operator', 'on', true)");
    assert.equal(
      (
        await audit.failure(
          'select notesapp_release_hosted_plan_writer($1, $2)',
          [currentEpoch, ' '],
        )
      ).code,
      '22023',
    );
    await audit.query('rollback');

    await audit.query('begin');
    await audit.query("select set_config('notesapp.operator', 'on', true)");
    assert.deepEqual(
      await audit.query(
        'select notesapp_release_hosted_plan_writer($1, $2) as released',
        [currentEpoch, 'Release in a transaction that rolls back'],
      ),
      [{ released: true }],
    );
    await audit.query('rollback');
    const stillFenced = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        sourceRevision: 5,
        plan,
        controls: { revision: written.data.controls.revision },
      },
    });
    assert.equal(codeOf(stillFenced.error), 'hosted_plan_writer_fenced');
    assert.deepEqual(
      await audit.query('select * from hosted_plan_writer_releases'),
      [],
    );

    const beforeRelease = Date.now();
    for (const retryReason of [reason, 'Repeat after losing the response']) {
      const released = await releaseOperatorHostedPlanWriter({
        headers: operator,
        body: { writerEpoch: currentEpoch, reason: retryReason },
      });
      assert.equal(released.response?.status, 204);
    }
    const releasedCapability = await readOperatorHostedPlanWriterCapability({
      headers: operator,
    });
    assert.deepEqual(releasedCapability.data, {
      ...capability.data,
      active: false,
      writerEpoch: currentEpoch,
    });
    const records = await audit.query<{
      epoch: number;
      actor: string;
      reason: string;
      at: Date;
    }>(
      'select writer_epoch::int as epoch, actor, reason, released_at as at from hosted_plan_writer_releases',
    );
    assert.equal(records.length, 1);
    const [record] = records;
    assert.ok(record);
    assert.equal(record.epoch, currentEpoch);
    assert.equal(record.actor, 'operator');
    assert.equal(record.reason, reason);
    assert.ok(
      record.at.getTime() >= beforeRelease && record.at.getTime() <= Date.now(),
    );
  } finally {
    await audit.close();
  }
  const olderWorker = await setOperatorHostedPlan({
    headers: operator,
    path,
    body: {
      sourceRevision: 5,
      plan,
      controls: { revision: written.data.controls.revision },
    },
  });
  assert.equal(olderWorker.response?.status, 200);
  assert.equal(
    responseOf(olderWorker.response).headers.get(receiptHeader),
    '4',
  );

  const reactivated = await claimOperatorHostedPlanWriter({
    headers: operator,
  });
  assert.equal(reactivated.data?.writerEpoch, currentEpoch + 1);
  const lateRelease = await releaseOperatorHostedPlanWriter({
    headers: operator,
    body: { writerEpoch: currentEpoch, reason },
  });
  assert.equal(lateRelease.response?.status, 409);
  const formerWriter = await setOperatorHostedPlan({
    headers: operator,
    path,
    body: {
      writerEpoch: currentEpoch,
      sourceRevision: 6,
      plan,
      controls: { revision: written.data.controls.revision },
    },
  });
  assert.equal(codeOf(formerWriter.error), 'hosted_plan_writer_fenced');
});

await test('hosted plan writer functions deny a session with no operator setting', async () => {
  const session = await openSession(database.runtimeUrl);
  try {
    assert.deepEqual(
      await session.query(
        "select current_setting('notesapp.operator', true) as operator",
      ),
      [{ operator: null }],
    );
    for (const operation of [
      'notesapp_claim_hosted_plan_writer()',
      "notesapp_release_hosted_plan_writer(1, 'Test release')",
      'notesapp_accepts_hosted_plan_writer(1)',
    ]) {
      const failure = await session.failure(`select public.${operation}`);
      assert.equal(failure.code, '42501');
      assert.match(failure.message, /only the operator can/);
    }
    assert.equal(
      (await session.failure('delete from hosted_plan_writer_releases')).code,
      '42501',
    );
  } finally {
    await session.close();
  }
});

async function writerEpochIn(session: TestSession): Promise<number> {
  const rows = await session.query<{ epoch: string }>(
    'select public.notesapp_claim_hosted_plan_writer()::text as epoch',
  );
  return Number(rows[0]?.epoch);
}

await test('a claim fences a write with an older repeatable read snapshot and rolls back safely', async () => {
  const someone = await member();
  const path = { accountId: someone.accountId };
  const initial = await claimOperatorHostedPlanWriter({ headers: operator });
  assert.ok(initial.data);
  const epoch = initial.data.writerEpoch;
  const before = await readOperatorAccount({ headers: operator, path });
  assert.ok(before.data);
  const revision = before.data.controls.revision;
  const plan = {
    id: 'manual',
    state: 'active',
    actions: [],
  } satisfies import('@tidynotebook/api-client').HostedPlan;
  const initialWrite = await setOperatorHostedPlan({
    headers: operator,
    path,
    body: {
      writerEpoch: epoch,
      sourceRevision: 1,
      plan,
      controls: { revision },
    },
  });
  assert.equal(initialWrite.response?.status, 200);

  const writer = await openSession(database.migrationUrl);
  const claimant = await openSession(database.migrationUrl);
  const observer = await openSession(database.migrationUrl);
  const former = await openSession(database.migrationUrl);
  try {
    const previousEpoch = async (session: TestSession) => {
      await session.query('begin isolation level repeatable read');
      await session.query("set local statement_timeout = '10s'");
      await session.query("select set_config('notesapp.operator', 'on', true)");
      assert.deepEqual(
        await session.query(
          'select hosted_plan_writer_epoch::text as epoch from installation_settings where id',
        ),
        [{ epoch: String(epoch) }],
      );
    };
    await previousEpoch(writer);
    await previousEpoch(former);
    const claimantPid = (
      await claimant.query<{ pid: number }>('select pg_backend_pid() as pid')
    )[0]?.pid;
    const writerPid = (
      await writer.query<{ pid: number }>('select pg_backend_pid() as pid')
    )[0]?.pid;
    await claimant.query('begin');
    await claimant.query("select set_config('notesapp.operator', 'on', true)");
    assert.equal(await writerEpochIn(claimant), epoch + 1);

    const staleWrite = writer
      .failure(
        `select public.notesapp_set_hosted_plan(
         $1::uuid, $2::bigint, 'locked'::public.account_standing, null::timestamptz,
         null::bigint, null::bigint, null::bigint, null::bigint, null::boolean,
         null::boolean, null::integer, null::jsonb, 2::bigint, $3::jsonb, $4::bigint
       )`,
        [someone.accountId, revision, JSON.stringify(plan), epoch],
      )
      .then(
        (failure) => failure,
        (error: unknown) => error,
      );
    const deadline = Date.now() + 5000;
    for (;;) {
      const rows = await observer.query<{ waiting: boolean }>(
        'select $1::integer = any(pg_blocking_pids($2::integer)) as waiting',
        [claimantPid, writerPid],
      );
      if (rows[0]?.waiting === true) break;
      assert.ok(Date.now() < deadline, 'the write did not wait for the claim');
      await setImmediate();
    }
    await claimant.query('commit');
    assert.equal(codeOf(await staleWrite), '40001');
    await writer.query('rollback');

    // A former function can reach the trigger with the same old snapshot.
    await assert.rejects(
      former.query(
        "update accounts set hosted_plan = jsonb_set(hosted_plan, '{sourceRevision}', '2') where id = $1",
        [someone.accountId],
      ),
      { code: '40001' },
    );
    await former.query('rollback');

    await claimant.query('begin');
    await claimant.query("select set_config('notesapp.operator', 'on', true)");
    assert.equal(await writerEpochIn(claimant), epoch + 2);
    await claimant.query('rollback');

    const after = await readOperatorAccount({ headers: operator, path });
    assert.deepEqual(after.data?.controls, before.data.controls);
    const retained = await setOperatorHostedPlan({
      headers: operator,
      path,
      body: {
        writerEpoch: epoch + 1,
        sourceRevision: 2,
        plan,
        controls: { revision },
      },
    });
    assert.equal(retained.response?.status, 200);
    const next = await claimOperatorHostedPlanWriter({ headers: operator });
    assert.equal(next.data?.writerEpoch, epoch + 2);
  } finally {
    await claimant.close();
    await Promise.all([writer.close(), observer.close(), former.close()]);
  }
});

await app.close();
await offApp.close();
await limitedApp.close();
await database.destroy();
await rm(directory, { recursive: true, force: true });
