/**
 * The browser error reports of the ingest, against a real server and
 * database (record 0264).
 *
 * It proves that a report of a signed-in account reaches the error tracker
 * with the closed list of fields, that Do Not Track does not stop a report,
 * that a signed-out browser cannot send one, and that a server without a
 * browser DSN answers 404.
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
import {
  configureClient,
  getAccount,
  ingestClientBatch,
  signInWithPassword,
} from '@tidynotebook/api-client';
import {
  AttemptCounters,
  bootstrapOwner,
  createAuth,
  createAuthPool,
  createAuthProtocol,
  createBrowserErrorSink,
  createHandlers,
  createIdentityAdapter,
  loadServerConfig,
  sessionAllowedBy,
} from '@tidynotebook/server';
import {
  createDocumentService,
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

const dsn = 'https://webkey@o1.ingest.de.sentry.io/42';
const commit = 'd'.repeat(40);
const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'tidynotebook-errors-'));
const environment = (reports: boolean): Record<string, string> => ({
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
  TIDYNOTEBOOK_AUTH_SECRET: 'errors-test-secret-value-0123456789',
  TIDYNOTEBOOK_LOG_LEVEL: 'error',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  TIDYNOTEBOOK_TRUSTED_PROXIES: 'loopback',
  TIDYNOTEBOOK_BUILD_COMMIT: commit,
  ...(reports
    ? {
        TIDYNOTEBOOK_SENTRY_WEB_DSN: dsn,
        TIDYNOTEBOOK_SENTRY_ENVIRONMENT: 'test',
      }
    : {}),
});
const config = loadServerConfig(environment(true));
assert.ok(config.browserErrors !== null);
const identity = openIdentityStore(database.runtimeUrl);
const content = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  { poolSize: 2 },
);
const authPool = createAuthPool(config);
const auth = await createAuth(
  config,
  { mail: null, sessionAllowed: sessionAllowedBy(identity) },
  authPool,
);
const adapter = createIdentityAdapter({
  auth: auth.auth,
  identity,
  servedOrigins: config.servedOrigins,
});
const forwarded: { url: string; auth: string; body: string }[] = [];
const attempts = new AttemptCounters();
const sink = createBrowserErrorSink({
  settings: config.browserErrors,
  send: async (url, init) => {
    forwarded.push({
      url: url instanceof Request ? url.url : url.toString(),
      auth: new Headers(init?.headers).get('x-sentry-auth') ?? '',
      body: typeof init?.body === 'string' ? init.body : '',
    });
    return new Response(null, { status: 200 });
  },
});
const start = (reports: boolean) =>
  startTestServer({
    environment: environment(reports),
    handlers: (value) =>
      createHandlers(value, undefined, {
        store: identity,
        content,
        attempts,
        ...(reports ? { browserErrors: sink } : {}),
      }),
    identity: adapter.resolver,
    protocols: [createAuthProtocol(config, auth.auth)],
  });
const server = await start(true);
const offServer = await start(false);
configureClient(server.baseUrl, undefined);

const email = 'errors-owner@notes.invalid';
const password = 'owner-password-123456';
await bootstrapOwner({ config, email, name: 'Errors Owner', password });
const signedIn = await signInWithPassword({
  headers: { origin: 'http://127.0.0.1' },
  body: { email, password },
});
const cookie = responseOf(signedIn.response)
  .headers.getSetCookie()
  .map((value) => (value.split(';')[0] ?? '').trim())
  .filter((value) => value !== '' && !value.endsWith('='))
  .join('; ');
const headers = { origin: 'http://127.0.0.1', cookie };
const accountId = (await getAccount({ headers })).data?.accountId ?? '';

const report = () => ({
  id: randomUUID(),
  event: {
    message: 'note text',
    user: { email },
    request: { url: 'http://127.0.0.1/w/abc123/notes?q=secret' },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: 'Cannot read the title of note text',
          stacktrace: {
            frames: [
              {
                filename: 'http://127.0.0.1/assets/start-a.js',
                lineno: 1,
                colno: 9,
              },
            ],
          },
        },
      ],
    },
  },
});

async function settled(count: number): Promise<void> {
  for (
    const giveUp = Date.now() + 5_000;
    forwarded.length < count && Date.now() < giveUp;
  )
    await delay(20);
}

await test('a report reaches the tracker with the kept fields only', async () => {
  const item = report();
  const answer = await ingestClientBatch({
    headers: { ...headers, 'user-agent': 'Mozilla/5.0 Firefox/150.0' },
    body: { kind: 'errors', events: [item] },
  });
  assert.equal(responseOf(answer.response).status, 202);
  await settled(1);
  assert.equal(forwarded.length, 1);
  const [sent] = forwarded;
  assert.equal(sent?.url, 'https://o1.ingest.de.sentry.io/api/42/envelope/');
  assert.match(sent?.auth ?? '', /sentry_key=webkey/);
  const lines = (sent?.body ?? '').split('\n');
  assert.equal(lines.length, 3);
  const event: unknown = JSON.parse(lines[2] ?? '{}');
  assert.partialDeepStrictEqual(event, {
    event_id: item.id.replaceAll('-', ''),
    user: { id: accountId },
    release: `core@${commit}`,
    environment: 'test',
    exception: { values: [{ value: '[removed]' }] },
    request: { headers: { 'User-Agent': 'Mozilla/5.0 Firefox/150.0' } },
  });
  for (const secret of ['note text', email, 'secret', 'abc123'])
    assert.ok(!(sent?.body ?? '').includes(secret), secret);
});

await test('Do Not Track does not stop a report', async () => {
  const answer = await ingestClientBatch({
    headers: { ...headers, dnt: '1', 'sec-gpc': '1' },
    body: { kind: 'errors', events: [report()] },
  });
  assert.equal(responseOf(answer.response).status, 202);
  await settled(2);
  assert.equal(forwarded.length, 2);
});

await test('a server without a browser DSN answers 404', async () => {
  configureClient(offServer.baseUrl, undefined);
  const answer = await ingestClientBatch({
    headers,
    body: { kind: 'errors', events: [report()] },
  });
  configureClient(server.baseUrl, undefined);
  assert.equal(responseOf(answer.response).status, 404);
});

await test('a signed-out browser cannot send a report', async () => {
  const answer = await ingestClientBatch({
    headers: { origin: 'http://127.0.0.1' },
    body: { kind: 'errors', events: [report()] },
  });
  assert.equal(responseOf(answer.response).status, 401);
});

await server.close();
await offServer.close();
await auth.close();
await authPool.end();
await content.close();
await identity.close();
await rm(storageRoot, { recursive: true, force: true });
