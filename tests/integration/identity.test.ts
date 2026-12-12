/** First-run setup and sign-in checks against real databases. */
import assert from 'node:assert/strict';
import { createHmac, hkdfSync, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import pg from 'pg';
import {
  configureClient,
  createOwner,
  exportWorkspace,
  getAccount,
  getAuthSession,
  getSetupStatus,
  listFiles,
  listWorkspaces,
  recordNotificationReceipt,
  signInWithPassword,
  signOut,
} from '@tidynotebook/api-client';
import {
  bootstrapOwner,
  createApp,
  loadServerConfig,
} from '@tidynotebook/server';
import { createDisposableDatabase, openSession } from './support/database.ts';

function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

/** The stable application error code of a failed generated call. */
function problemCode(error: unknown): string {
  if (error === null || typeof error !== 'object') return '';
  const code: unknown = Object.fromEntries(Object.entries(error))['code'];
  return typeof code === 'string' ? code : '';
}

function cookieHeader(values: readonly string[]): string {
  return values
    .map((value) => (value.split(';')[0] ?? '').trim())
    .filter((value) => value !== '' && !value.endsWith('='))
    .join('; ');
}

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(
  join(tmpdir(), 'tidynotebook-identity-test-'),
);
const config = loadServerConfig({
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
  TIDYNOTEBOOK_AUTH_SECRET: 'identity-test-secret-value-0123456789',
  TIDYNOTEBOOK_ADDITIONAL_ORIGINS: 'http://localhost',
  TIDYNOTEBOOK_LOG_LEVEL: 'silent',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '8388608',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
});
const app = await createApp(config);
await app.listen({ host: '127.0.0.1', port: 0 });
const address: string | AddressInfo | null = app.server.address();
if (address === null || typeof address === 'string')
  throw new Error('The test server did not bind a TCP port.');
const baseUrl = `http://127.0.0.1:${String(address.port)}`;
configureClient(baseUrl, undefined);

let email = '';
let password = '';
let ownerCookie = '';

await test('a new installation reports that setup is required', async () => {
  const result = await getSetupStatus();
  assert.equal(result.error, undefined);
  assert.equal(result.data?.initialized, false);
  // An installation that names no setup code, such as the hosted service,
  // asks for none.
  assert.equal(result.data?.setupCodeRequired, false);
});

await test('setup refuses a write from an origin this deployment does not serve', async () => {
  // Setup is the one write that a stranger can reach, and it answers with a
  // session cookie. It reads the same served origin list as every guarded
  // write, so a page of another origin cannot start this installation.
  const foreign = await createOwner({
    headers: { origin: 'https://attacker.invalid' },
    body: {
      email: 'foreign-owner@notes.invalid',
      password: 'foreign-owner-password-1',
    },
  });
  assert.equal(responseOf(foreign.response).status, 403);
  assert.equal(problemCode(foreign.error), 'forbidden');

  // A caller that names no origin at all did not come from a browser page.
  const nameless = await createOwner({
    body: {
      email: 'nameless-owner@notes.invalid',
      password: 'nameless-owner-password-1',
    },
  });
  assert.equal(responseOf(nameless.response).status, 403);
  assert.equal(problemCode(nameless.error), 'origin_required');

  // Neither attempt created the single user, so the served origin below still
  // finds an empty installation.
  const status = await getSetupStatus();
  assert.equal(status.data?.initialized, false);
});

await test('owner setup reports an auth write failure and keeps setup open', async (t) => {
  for (const statement of ['insert into "auth_user"', 'update "auth_user"']) {
    await t.test(statement, async (context) => {
      const stopped = stopQueries(context, statement, 'client');
      const result = await createOwner({
        headers: { origin: 'http://127.0.0.1' },
        body: {
          email: 'setup-db-outage@notes.invalid',
          password: 'setup-db-outage-password-1',
        },
      });
      assert.ok(stopped.stopped() > 0);
      assert.equal(responseOf(result.response).status, 503);
      assert.equal(problemCode(result.error), 'storage_unavailable');
      stopped.restore();
      assert.equal((await getSetupStatus()).data?.initialized, false);
    });
  }
});

await test('one concurrent setup request creates the only user', async () => {
  const candidates = [
    {
      email: 'owner-a@notes.invalid',
      password: 'owner-a-password-123456',
    },
    {
      email: 'owner-b@notes.invalid',
      password: 'owner-b-password-123456',
    },
  ] as const;
  const results = await Promise.all(
    candidates.map((body) =>
      createOwner({
        headers: { origin: 'http://127.0.0.1' },
        body,
      }),
    ),
  );
  const statuses = results.map((result) => responseOf(result.response).status);
  assert.deepEqual(
    [...statuses].sort((left, right) => left - right),
    [201, 403],
  );
  const winnerIndex = statuses.indexOf(201);
  const loserIndex = statuses.indexOf(403);
  const winner = results[winnerIndex];
  const winnerCredentials = candidates[winnerIndex];
  const loserCredentials = candidates[loserIndex];
  assert.ok(winner !== undefined);
  assert.ok(winnerCredentials !== undefined);
  assert.ok(loserCredentials !== undefined);
  assert.equal(winner.error, undefined, JSON.stringify(winner.error));
  email = winnerCredentials.email;
  password = winnerCredentials.password;
  ownerCookie = cookieHeader(
    responseOf(winner.response).headers.getSetCookie(),
  );
  assert.ok(ownerCookie.length > 0);

  const status = await getSetupStatus();
  assert.equal(status.data?.initialized, true);

  const losingSignIn = await signInWithPassword({
    headers: { origin: 'http://127.0.0.1' },
    body: loserCredentials,
  });
  assert.equal(responseOf(losingSignIn.response).status, 401);
});

await test('setup refuses every later account', async () => {
  const result = await createOwner({
    headers: { origin: 'http://127.0.0.1' },
    body: {
      email: 'second@notes.invalid',
      password: 'second-password-123456',
    },
  });
  assert.equal(responseOf(result.response).status, 403);
});

await test('the owner session has one personal workspace', async () => {
  const state = await openSession(database.migrationUrl);
  try {
    const [record] = await state.query<{ completed: boolean }>(
      'select completed_at is not null as completed from workspace_welcome_notes',
    );
    assert.equal(
      record?.completed,
      true,
      'the owner record is completed before workspace access',
    );
  } finally {
    await state.close();
  }
  const headers = { origin: 'http://127.0.0.1', cookie: ownerCookie };
  const account = await getAccount({ headers });
  assert.equal(account.data?.email, email);
  const workspaces = await listWorkspaces({ headers });
  assert.equal(workspaces.data?.workspaces.length, 1);
  assert.equal(workspaces.data?.workspaces[0]?.role, 'owner');
});

await test('setup leaves exactly one note, the welcome note', async () => {
  // The starter note used to be a local draft that the empty state offered,
  // so it had no version and it could be made again. It is now written once,
  // during setup, through the commit path the create operation uses.
  const headers = { origin: 'http://127.0.0.1', cookie: ownerCookie };
  const workspaces = await listWorkspaces({ headers });
  const workspaceId = workspaces.data?.workspaces[0]?.workspaceId;
  assert.ok(typeof workspaceId === 'string');
  const files = await listFiles({ headers, path: { workspaceId } });
  assert.equal(files.error, undefined, JSON.stringify(files.error));
  assert.deepEqual(
    files.data?.files.map((file) => file.path),
    ['Welcome to Tidy Notebook.md'],
  );
  const welcome = files.data?.files[0];
  assert.equal(welcome?.kind, 'note');
  // It is a normal note: it carries a version, so History and every other
  // device can reach it.
  assert.ok(
    typeof welcome?.headRevisionId === 'string' &&
      welcome.headRevisionId.length > 0,
  );
});

await test('the owner can sign in again with the selected password', async () => {
  const result = await signInWithPassword({
    headers: { origin: 'http://127.0.0.1' },
    body: { email, password },
  });
  assert.equal(result.error, undefined);
  assert.ok(cookieHeader(responseOf(result.response).headers.getSetCookie()));
});

await test('no auth answer hands the session token to page script', async () => {
  // BE-22. The browser already holds the token in an HttpOnly cookie. A copy
  // in the answer body would only widen where the secret can leak. The
  // adapter strips it from every auth answer, so a protocol library release
  // that starts returning it cannot widen the surface without this failing.
  const signIn = await signInWithPassword({
    headers: { origin: 'http://127.0.0.1' },
    body: { email, password },
  });
  const signInResponse = responseOf(signIn.response);
  assert.equal(signInResponse.status, 200);
  assert.equal(signIn.error, undefined);
  assert.equal(JSON.stringify(signIn.data).includes('token'), false);
  // The cookie still carries it, so the session works.
  const cookie = cookieHeader(signInResponse.headers.getSetCookie());
  assert.ok(cookie.length > 0);

  const session = await app.inject({
    method: 'GET',
    url: '/api/auth/get-session',
    headers: { origin: 'http://127.0.0.1', cookie },
  });
  assert.equal(session.statusCode, 200);
  const record: unknown = JSON.parse(session.body);
  assert.ok(
    typeof record === 'object' && record !== null && 'session' in record,
    'the session answer is a record with a session',
  );
  const held: unknown = record.session;
  assert.ok(typeof held === 'object' && held !== null);
  assert.equal('token' in held, false);
  assert.equal('token' in record, false);
  // The parts the client needs are still there.
  assert.ok('id' in held && typeof held.id === 'string');
});

function stopQueries(
  t: TestContext,
  statement: string,
  target: 'pool' | 'client' = 'pool',
  code = '57P01',
) {
  const prototype = target === 'pool' ? pg.Pool.prototype : pg.Client.prototype;
  const query: unknown = Reflect.get(prototype, 'query');
  assert.ok(typeof query === 'function');
  let stopped = 0;
  const patch = t.mock.method(
    prototype,
    'query',
    function (this: pg.Pool | pg.Client, ...args: unknown[]) {
      const input = args[0];
      const sql: unknown =
        input !== null && typeof input === 'object' && 'text' in input
          ? input.text
          : input;
      if (typeof sql === 'string' && sql.includes(statement)) {
        stopped += 1;
        throw Object.assign(new Error('Test database query failed.'), { code });
      }
      return Reflect.apply(query, this, args);
    },
  );
  return { stopped: () => stopped, restore: () => patch.mock.restore() };
}

await test('the public session lookup reports a connection failure after rate limiting', async (t) => {
  const reads = stopQueries(t, 'from "auth_session"');
  const result = await getAuthSession({
    headers: { origin: 'http://127.0.0.1', cookie: ownerCookie },
  });
  assert.equal(responseOf(result.response).status, 503);
  assert.equal(problemCode(result.error), 'storage_unavailable');
  assert.ok(reads.stopped() > 0);
});

await test('password sign-in reports a database failure before and after rate limiting', async (t) => {
  for (const table of ['auth_rate_limit', 'auth_user']) {
    await t.test(table, async (context) => {
      const reads = stopQueries(context, `from "${table}"`);
      const logged = context.mock.method(console, 'error', () => {});
      const result = await signInWithPassword({
        headers: { origin: 'http://127.0.0.1' },
        body: { email, password },
      });
      assert.ok(reads.stopped() > 0);
      assert.equal(responseOf(result.response).status, 503);
      assert.equal(problemCode(result.error), 'storage_unavailable');
      assert.equal(logged.mock.callCount(), 0);
    });
  }
});

await test('a locked sign-in rate-limit row returns a retryable storage error', async () => {
  const request = () =>
    signInWithPassword({
      headers: { origin: config.origin },
      body: { email, password },
      signal: AbortSignal.timeout(5000),
    });
  const maintenance = await openSession(database.migrationUrl);
  try {
    await maintenance.query('begin');
    const locked = await maintenance.query(
      `select id from public.auth_rate_limit where key like '%/sign-in/email' for update`,
    );
    assert.ok(locked.length > 0);
    const refused = await request();
    assert.equal(responseOf(refused.response).status, 503);
    assert.equal(problemCode(refused.error), 'storage_unavailable');
    assert.equal(responseOf(refused.response).headers.get('retry-after'), '1');
  } finally {
    await maintenance.close();
  }
  assert.equal(responseOf((await request()).response).status, 200);
});

await test('a statement timeout after rate limiting is retryable', async (t) => {
  const reads = stopQueries(t, 'from "auth_user"', 'pool', '57014');
  const result = await signInWithPassword({
    headers: { origin: config.origin },
    body: { email, password },
  });
  assert.ok(reads.stopped() > 0);
  assert.equal(responseOf(result.response).status, 503);
  assert.equal(problemCode(result.error), 'storage_unavailable');
  assert.equal(responseOf(result.response).headers.get('retry-after'), '1');
});

await test('an unrecorded notification receipt can be retried after a database failure', async (t) => {
  const signingKey = Buffer.from(
    hkdfSync('sha256', config.authSecret, 'notesapp', 'web push receipt', 32),
  );
  for (const statement of [
    'notesapp_count_attempt',
    'public.record_notification_receipt',
  ]) {
    await t.test(statement, async (context) => {
      const id = randomUUID();
      const receipt = `${id}.${createHmac('sha256', signingKey).update(id).digest('base64url')}`;
      const reads = stopQueries(context, statement);
      const post = () => recordNotificationReceipt({ body: { receipt } });
      const result = await post();
      assert.ok(reads.stopped() > 0);
      assert.equal(responseOf(result.response).status, 503);
      assert.equal(problemCode(result.error), 'storage_unavailable');
      reads.restore();
      assert.equal(responseOf((await post()).response).status, 204);
    });
  }
});

await test('workspace export reports a database failure while checking its rate limit', async (t) => {
  const headers = { origin: config.origin, cookie: ownerCookie };
  const workspaceId = (await listWorkspaces({ headers })).data?.workspaces[0]
    ?.workspaceId;
  assert.ok(workspaceId);
  const reads = stopQueries(t, 'notesapp_count_attempt');
  const result = await exportWorkspace({ headers, path: { workspaceId } });
  assert.ok(reads.stopped() > 0);
  assert.equal(responseOf(result.response).status, 503);
  assert.equal(problemCode(result.error), 'storage_unavailable');
});

await test('sign-out can be retried if session deletion fails', async (t) => {
  const origin = config.origin;
  const signedIn = await signInWithPassword({
    headers: { origin },
    body: { email, password },
  });
  const cookie = cookieHeader(
    responseOf(signedIn.response).headers.getSetCookie(),
  );
  assert.ok(cookie);
  const headers = { origin, cookie };
  const foreign = await signOut({
    headers: { cookie, origin: 'https://unserved.invalid' },
    body: {},
  });
  assert.equal(responseOf(foreign.response).status, 403);
  assert.deepEqual(responseOf(foreign.response).headers.getSetCookie(), []);
  const stopped = stopQueries(t, 'delete from "auth_session"');
  const attempt = await signOut({ headers, body: {} });
  assert.ok(stopped.stopped() > 0);
  assert.equal(responseOf(attempt.response).status, 503);
  assert.equal(problemCode(attempt.error), 'storage_unavailable');
  assert.deepEqual(responseOf(attempt.response).headers.getSetCookie(), []);
  stopped.restore();
  assert.ok((await getAuthSession({ headers })).data?.session);
  const retried = await signOut({ headers, body: {} });
  assert.equal(responseOf(retried.response).status, 200);
  assert.ok(
    responseOf(retried.response)
      .headers.getSetCookie()
      .some((value) => /Max-Age=0/i.test(value)),
  );
  assert.equal((await getAuthSession({ headers })).data, null);
});

await test('the bootstrap command refuses to create a second account', async () => {
  // BE-23. The pre-check runs outside the write, so the guard that decides is
  // the first-run ground of the registration function. It must fail the
  // command instead of making a second account for a fresh identity user.
  // Every later account comes in through an invitation (record 0108).
  await assert.rejects(
    bootstrapOwner({
      config,
      email: 'bootstrap-second@notes.invalid',
      name: 'Second',
      password: 'bootstrap-second-password-1',
    }),
    /the first account already exists/,
  );
  const workspaces = await listWorkspaces({
    headers: { origin: 'http://127.0.0.1', cookie: ownerCookie },
  });
  assert.equal(workspaces.data?.workspaces.length, 1);
});

await test('the public Better Auth sign-up route is not mounted', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers: { origin: 'http://127.0.0.1' },
    payload: {
      email: 'bypass@notes.invalid',
      name: 'Bypass',
      password: 'bypass-password-123456',
    },
  });
  assert.equal(response.statusCode, 404);
});

await app.close();
await rm(storageRoot, { recursive: true, force: true });
await database.destroy();
