/**
 * The account settings, against a real server and database.
 *
 * Record 0103 adds the spell check to the settings that follow an account,
 * and it lets one write change one setting. This file proves the default of
 * an account that never chose, the member that a write keeps, and the
 * refusal of a write that names nothing, through the served operations and a
 * real session.
 *
 * Start the service first:
 *
 * ```sh
 * sudo -n docker compose -f compose.test.yaml up -d --wait
 * ```
 */
import assert from 'node:assert/strict';
import { createECDH, randomUUID, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  type PreferencesInput,
  configureClient,
  createNotificationChannel,
  updateNotificationChannel,
  deleteNotificationChannel,
  listNotificationChannels,
  testNotificationChannel,
  registerPushChannel,
  getPushKey,
  createApiKey,
  getAccount,
  signInWithPassword,
  updatePreferences,
} from '@notesapp/api-client';
import { defaultSpellCheck, defaultTaskPreferences } from '@notesapp/core';
import {
  bootstrapOwner,
  createAuth,
  createAuthPool,
  createAuthProtocol,
  createHandlers,
  createIdentityAdapter,
  loadServerConfig,
  type ServerConfig,
  sessionAllowedBy,
} from '@notesapp/server';
import {
  createDocumentService,
  openAttachmentStore,
  openFileObjectStore,
  openIdentityStore,
  openWorkspaceStore,
  runMigrations,
} from '@notesapp/storage-server';
import {
  createDisposableDatabase,
  openSession,
  testPassword,
  testIdentityPassword,
} from './support/database.ts';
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

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'notesapp-preferences-'));
const environment = (): Record<string, string> => ({
  NOTESAPP_ORIGIN: 'http://127.0.0.1',
  NOTESAPP_DATABASE_URL: database.runtimeUrl,
  NOTESAPP_AUTH_DATABASE_URL: database.authUrl,
  NOTESAPP_STORAGE_ROOT: storageRoot,
  NOTESAPP_AUTH_SECRET: 'preferences-test-secret-value-0123456789',
  NOTESAPP_LOG_LEVEL: 'error',
  NOTESAPP_MAX_BODY_BYTES: '1048576',
  NOTESAPP_MAX_HEADER_BYTES: '16384',
  NOTESAPP_REQUEST_TIMEOUT_MS: '60000',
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
  {
    poolSize: 2,
  },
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
const server = await startTestServer({
  environment: environment(),
  handlers: (value) =>
    createHandlers(value, undefined, { store: identity, content, attachments }),
  identity: adapter.resolver,
  protocols: [createAuthProtocol(config, auth.auth)],
});
configureClient(server.baseUrl, undefined);

const email = 'preferences-owner@notes.invalid';
const password = 'owner-password-123456';
await bootstrapOwner({ config, email, name: 'Settings Owner', password });
const signedIn = await signInWithPassword({
  headers: { origin: 'http://127.0.0.1' },
  body: { email, password },
});
const cookie = cookieHeader(
  responseOf(signedIn.response).headers.getSetCookie(),
);
const headers = { origin: 'http://127.0.0.1', cookie };

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The settings without the consent period, which the server makes. The
 * period must still be a uuid.
 */
function chosen<T extends { readonly usageAnalyticsPeriod?: string }>(
  preferences: T | undefined,
): Omit<T, 'usageAnalyticsPeriod'> {
  assert.ok(preferences);
  const { usageAnalyticsPeriod, ...rest } = preferences;
  assert.match(usageAnalyticsPeriod ?? '', uuidPattern);
  return rest;
}

/** The settings that the account answers now. */
async function preferencesNow() {
  const account = await getAccount({ headers });
  assert.equal(account.error, undefined, JSON.stringify(account.error));
  return chosen(account.data?.preferences);
}

await test('an account that never chose has its spelling checked', async () => {
  assert.equal(defaultSpellCheck, true);
  assert.deepEqual(await preferencesNow(), {
    appearance: 'system',
    themeFamily: 'default',
    spellCheck: true,
    usageAnalytics: true,
    startView: null,
    themes: [],
    tasks: defaultTaskPreferences,
  });
});

await test('a write keeps every setting that it does not name', async () => {
  const before = await preferencesNow();
  const off = await updatePreferences({
    headers,
    body: { spellCheck: false },
  });
  assert.equal(off.error, undefined, JSON.stringify(off.error));
  assert.deepEqual(chosen(off.data), { ...before, spellCheck: false });

  // The theme write of a client that knows no spell check leaves it off.
  const theme = await updatePreferences({
    headers,
    body: { appearance: 'dark', themeFamily: 'ink' },
  });
  assert.equal(theme.error, undefined, JSON.stringify(theme.error));
  assert.deepEqual(await preferencesNow(), {
    ...before,
    appearance: 'dark',
    themeFamily: 'ink',
    spellCheck: false,
  });

  const on = await updatePreferences({ headers, body: { spellCheck: true } });
  assert.equal(on.error, undefined, JSON.stringify(on.error));
  assert.deepEqual(await preferencesNow(), {
    ...before,
    appearance: 'dark',
    themeFamily: 'ink',
    spellCheck: true,
  });
});

await test('the analytics choice is stored alone, and an opt-in starts a new period', async () => {
  const before = await getAccount({ headers });
  const period = before.data?.preferences.usageAnalyticsPeriod;
  const off = await updatePreferences({
    headers,
    body: { usageAnalytics: false },
  });
  assert.equal(off.error, undefined, JSON.stringify(off.error));
  assert.deepEqual(chosen(off.data), {
    ...chosen(before.data?.preferences),
    usageAnalytics: false,
  });
  const on = await updatePreferences({
    headers,
    body: { usageAnalytics: true },
  });
  assert.equal(on.data?.usageAnalytics, true);
  assert.match(String(on.data?.usageAnalyticsPeriod), uuidPattern);
  assert.notEqual(on.data?.usageAnalyticsPeriod, period);
  assert.notEqual(
    on.data?.usageAnalyticsPeriod,
    off.data?.usageAnalyticsPeriod,
  );
});

await test('a refused write changes nothing', async () => {
  const before = await preferencesNow();
  const empty = await updatePreferences({ headers, body: {} });
  assert.equal(responseOf(empty.response).status, 400);
  const refused = await updatePreferences({
    headers,
    body: { themeFamily: 'Not a slug', spellCheck: false },
  });
  assert.equal(responseOf(refused.response).status, 400);
  assert.deepEqual(await preferencesNow(), before);
});

await test('a start view is stored and survives other writes', async () => {
  const chosen = await updatePreferences({
    headers,
    body: { startView: 'daily-note' },
  });
  assert.equal(chosen.error, undefined, JSON.stringify(chosen.error));
  assert.equal(chosen.data?.startView, 'daily-note');
  await updatePreferences({ headers, body: { spellCheck: true } });
  const account = await getAccount({ headers });
  assert.equal(account.data?.preferences.startView, 'daily-note');
});

await test('a stale device report cannot replace a manual zone or queue another schedule change', async () => {
  async function write(tasks: NonNullable<PreferencesInput['tasks']>) {
    const response = await updatePreferences({ headers, body: { tasks } });
    assert.equal(response.error, undefined, JSON.stringify(response.error));
    return response.data?.tasks;
  }
  const first = await write({ deviceTimeZone: 'Asia/Tokyo', version: 0 });
  assert.equal(first?.version, 1);
  assert.deepEqual(
    await write({ deviceTimeZone: 'Asia/Tokyo', version: 1 }),
    first,
  );
  const manual = await write({
    timeZoneAutomatic: false,
    timeZone: 'America/Los_Angeles',
    automaticReminderMinutes: null,
  });
  assert.equal(manual?.version, 2);
  assert.equal(manual?.timeZone, 'America/Los_Angeles');
  assert.equal(manual?.automaticReminderMinutes, null);
  assert.deepEqual(
    await write({ deviceTimeZone: 'Asia/Tokyo', version: 1 }),
    manual,
  );
  assert.deepEqual(
    await write({ deviceTimeZone: 'Asia/Tokyo', version: 2 }),
    manual,
  );
  const lists = await write({ allWorkspaces: true });
  assert.equal(lists?.allWorkspaces, true);
  assert.equal(lists?.version, 2);
  await write({ listSorts: { today: 'title-desc' } });
  const sorted = await write({ listSorts: { inbox: 'added-desc' } });
  assert.deepEqual(sorted, {
    ...lists,
    listSorts: { today: 'title-desc', inbox: 'added-desc' },
  });
  const inboxDeadline = await updatePreferences({
    headers,
    body: { tasks: { listSorts: { inbox: 'deadline-asc' } } },
  });
  assert.equal(responseOf(inboxDeadline.response).status, 400);
  const invalid = await updatePreferences({
    headers,
    body: { tasks: { timeZone: 'Invalid/Zone' } },
  });
  assert.equal(responseOf(invalid.response).status, 403);
  const automatic = await write({ timeZoneAutomatic: true });
  assert.equal(automatic?.version, 3);
  assert.deepEqual(
    await write({ deviceTimeZone: 'Asia/Tokyo', version: 1 }),
    automatic,
  );
  const east = await write({ deviceTimeZone: 'Asia/Tokyo', version: 3 });
  assert.equal(east?.timeZone, 'Asia/Tokyo');
  assert.equal(east?.version, 4);
  assert.deepEqual(east?.listSorts, sorted?.listSorts);
});

await test('only the account session manages channels, and neither credentials nor endpoints enter a response', async () => {
  const { data: push } = await getPushKey({ headers });
  assert.deepEqual(push, { publicKey: null });
  const made = await createNotificationChannel({
    headers,
    body: {
      kind: 'ntfy',
      name: 'Desk',
      publicConfig: { server: 'https://example.invalid', topic: 'tasks' },
      accessToken: 'test-ntfy-credential',
    },
  });
  assert.equal(made.error, undefined, JSON.stringify(made.error));
  assert.ok(made.data);
  const channel = made.data;
  assert.equal(channel.showTaskName, true);
  assert.equal(channel.enabled, false);
  const enable = await updateNotificationChannel({
    headers,
    path: { channelId: channel.id },
    body: { enabled: true },
  });
  assert.equal(responseOf(enable.response).status, 403);
  assert.equal(channel.revision, 1);
  const path = { channelId: channel.id };
  const listed = await listNotificationChannels({ headers });
  assert.deepEqual(listed.data?.channels, [channel]);
  assert.doesNotMatch(
    JSON.stringify(listed.data),
    /test-ntfy-credential|sealedConfig|accessToken/,
  );
  const changed = await updateNotificationChannel({
    headers,
    path,
    body: { name: 'Work', showTaskName: false },
  });
  assert.equal(changed.data?.revision, 1);
  assert.equal(changed.data?.showTaskName, false);
  assert.deepEqual(
    (await testNotificationChannel({ headers, body: path })).data,
    { result: 'unavailable' },
  );
  const key = await createApiKey({
    headers,
    body: { name: 'Channel access check' },
  });
  assert.ok(key.data);
  const keyHeaders = { authorization: 'Bearer ' + key.data.token };
  for (const answer of [
    await listNotificationChannels({ headers: keyHeaders }),
    await getPushKey({ headers: keyHeaders }),
    await updateNotificationChannel({
      headers: keyHeaders,
      path,
      body: { name: 'New' },
    }),
    await deleteNotificationChannel({ headers: keyHeaders, path }),
    await testNotificationChannel({ headers: keyHeaders, body: path }),
  ])
    assert.equal(responseOf(answer.response).status, 401);
  const refused = await registerPushChannel({
    headers,
    body: {
      id: channel.id,
      browser: 'Browser',
      name: 'Desk',
      endpoint: 'https://example.invalid/private',
      keys: { auth: 'abc', p256dh: 'abc' },
    },
  });
  assert.equal(responseOf(refused.response).status, 403);
  assert.deepEqual((await deleteNotificationChannel({ headers, path })).data, {
    removed: true,
  });
  assert.deepEqual((await listNotificationChannels({ headers })).data, {
    channels: [],
  });
});

await test('ntfy test sends use the saved token only on its own server', async (t) => {
  const sends: unknown[] = [];
  const app = await startTestServer({
    environment: environment(),
    handlers: (value) =>
      createHandlers(value, undefined, {
        store: identity,
        content,
        attachments,
        channelProviders: {
          supports: (kind) => kind === 'ntfy',
          pushKey: null,
          async test(channel, secret) {
            const saved: unknown = JSON.parse(secret);
            sends.push({ config: channel.publicConfig, secret: saved });
            return 'sent';
          },
        },
      }),
    identity: adapter.resolver,
  });
  configureClient(app.baseUrl, undefined);
  t.after(async () => {
    configureClient(server.baseUrl, undefined);
    await app.close();
  });
  const first = { server: 'https://one.example', topic: 'tasks' };
  const other = { ...first, server: 'https://two.example' };
  const input = {
    kind: 'ntfy' as const,
    name: 'Home',
    publicConfig: first,
    accessToken: 'example-token',
  };
  assert.equal(
    (await testNotificationChannel({ headers, body: input })).data?.result,
    'sent',
  );
  assert.deepEqual(
    (await listNotificationChannels({ headers })).data?.channels,
    [],
  );
  const made = await createNotificationChannel({ headers, body: input });
  assert.ok(made.data?.enabled);
  const path = { channelId: made.data.id };
  assert.doesNotMatch(JSON.stringify(made.data), /example-token|accessToken/);
  await updateNotificationChannel({ headers, path, body: { name: 'Desk' } });
  assert.equal(
    (await testNotificationChannel({ headers, body: path })).data?.result,
    'sent',
  );
  await updateNotificationChannel({
    headers,
    path,
    body: { publicConfig: other },
  });
  assert.equal(
    (await testNotificationChannel({ headers, body: path })).data?.result,
    'sent',
  );
  assert.deepEqual(sends, [
    { config: first, secret: { accessToken: 'example-token' } },
    { config: first, secret: { accessToken: 'example-token' } },
    { config: other, secret: { accessToken: null } },
  ]);
  assert.equal(
    (await deleteNotificationChannel({ headers, path })).data?.removed,
    true,
  );
});

await test('a browser renews a saved push channel without changing its settings or recreating a removed channel', async (t) => {
  const key = createECDH('prime256v1');
  key.generateKeys();
  const publicKey = key.getPublicKey().toString('base64url');
  const pushServer = await startTestServer({
    environment: environment(),
    handlers: (value) =>
      createHandlers(value, undefined, {
        store: identity,
        content,
        attachments,
        channelProviders: {
          supports: (kind) => kind === 'webpush',
          pushKey: publicKey,
          test: async () => 'unavailable',
        },
      }),
    identity: adapter.resolver,
  });
  configureClient(pushServer.baseUrl, undefined);
  t.after(async () => {
    configureClient(server.baseUrl, undefined);
    await pushServer.close();
  });
  const id = randomUUID(),
    path = { channelId: id };
  const body = {
    id,
    browser: 'Browser',
    name: 'Desk',
    endpoint: 'https://example.invalid/push/desk',
    keys: { p256dh: publicKey, auth: randomBytes(16).toString('base64url') },
  };
  assert.equal((await getPushKey({ headers })).data?.publicKey, publicKey);
  const privacy = await updatePreferences({
    headers,
    body: { tasks: { showTaskName: false } },
  });
  assert.equal(privacy.data?.tasks?.showTaskName, false);
  const registered = await registerPushChannel({ headers, body });
  assert.equal(registered.data?.showTaskName, false);
  assert.equal(registered.data?.enabled, true);
  const changed = await updateNotificationChannel({
    headers,
    path,
    body: { showTaskName: false, enabled: false },
  });
  assert.equal(changed.data?.revision, 2);
  const renew = () =>
    registerPushChannel({ headers, body: { ...body, renewOnly: true } });
  assert.deepEqual((await renew()).data, changed.data);
  assert.doesNotMatch(
    JSON.stringify((await listNotificationChannels({ headers })).data),
    /example.invalid|p256dh|endpoint/,
  );
  await updatePreferences({ headers, body: { tasks: { showTaskName: true } } });
  assert.equal((await renew()).data?.showTaskName, true);
  assert.ok((await deleteNotificationChannel({ headers, path })).data);
  assert.equal((await renew()).response?.status, 404);
  assert.deepEqual((await listNotificationChannels({ headers })).data, {
    channels: [],
  });
});

await test('device reports and saved aliases use an equivalent time zone recognized by PostgreSQL', async (t) => {
  const db = await openSession(database.migrationUrl);
  t.after(() => db.close());
  const current = (await getAccount({ headers })).data?.preferences.tasks;
  assert.ok(current);
  const report = await updatePreferences({
    headers,
    body: {
      tasks: { deviceTimeZone: 'Asia/Calcutta', version: current.version },
    },
  });
  assert.ok(report.data?.tasks?.timeZone);
  async function checkClock() {
    const rows = await db.query(
      "select to_char(timestamptz '2026-03-08 07:00:00+00' at time zone time_zone,'HH24:MI') as local from account_preferences where time_zone is not null",
    );
    assert.deepEqual(rows, [{ local: '12:30' }]);
  }
  await checkClock();
  await db.query(
    "update account_preferences set time_zone='Asia/Calcutta' where time_zone is not null",
  );
  await runMigrations({
    databaseUrl: database.migrationUrl,
    runtimePassword: testPassword(),
    authPassword: testIdentityPassword(),
    documents: createDocumentService(),
  });
  await checkClock();
  await db.query(
    "update account_preferences set time_zone='Unknown/Zone' where time_zone is not null",
  );
  await runMigrations({
    databaseUrl: database.migrationUrl,
    runtimePassword: testPassword(),
    authPassword: testIdentityPassword(),
    documents: createDocumentService(),
  });
  assert.deepEqual(
    await db.query(
      'select time_zone from account_preferences where time_zone is not null',
    ),
    [],
  );
});

await server.close();
await auth.close();
await authPool.end();
await attachments.close();
await content.close();
await identity.close();
await rm(storageRoot, { recursive: true, force: true });
