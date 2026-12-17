/**
 * Counts the PostgreSQL round trips of each request and measures its time
 * behind a network delay.
 *
 * On one machine a round trip costs almost nothing, so a request that makes
 * twenty of them looks as fast as a request that makes three. This run puts a
 * TCP proxy between the built server and PostgreSQL. The proxy holds each
 * message of the server for a fixed time, and counts one round trip each time
 * a connection sends after it received.
 *
 * - The warm table sends the requests of each route one after the other.
 * - The busy table sends them on eight connections at the same time.
 * - The quiet table waits before each request, as a small installation does
 *   between two reads of one device.
 *
 * The server also runs a background query every 15 seconds. The median of the
 * round trips leaves it out, so a count needs at least ten samples.
 *
 * Every number is a measured result to report on the change, never in a
 * document. The run fails only when a request fails.
 *
 * Usage: node tools/performance/round-trips.ts [--delay=3] [--samples=100]
 *   [--quiet-samples=0] [--quiet-seconds=12] [--port=4410] [--trace] [--json]
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  commitChangeset,
  maxFilesPerChangeset,
  snapshotRevisionBatchSize,
  syncProtocolVersion,
  verifyActor,
  workspaceText,
  type Actor,
} from '@tidynotebook/core';
import { bootstrapOwner, loadServerConfig } from '@tidynotebook/server';
import {
  authRole,
  createDocumentService,
  createTestDatabase,
  dropTestDatabase,
  openWorkspaceStore,
  provisionAccounts,
  provisionWorkspace,
  runMigrations,
  runtimeRole,
  testAuthPassword,
  testDatabaseUrl,
  testRuntimePassword,
  withCredentials,
} from '@tidynotebook/storage-server';

const { values: given } = parseArgs({
  options: {
    delay: { type: 'string', default: '3' },
    samples: { type: 'string', default: '100' },
    'quiet-samples': { type: 'string', default: '0' },
    'quiet-seconds': { type: 'string', default: '12' },
    port: { type: 'string', default: '4410' },
    trace: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
  },
});
const delayMs = Number(given.delay);
const samples = Number(given.samples);
const quietSamples = Number(given['quiet-samples']);
const quietMs = Number(given['quiet-seconds']) * 1000;
const port = Number(given.port);

const password = 'performance-password-0123456789';
const email = 'round-trips@notes.invalid';
const notes = 1000;
const tasks = 500;
const otherWorkspaces = 4;
const warmup = 10;
const busyConnections = 8;
const legalVersion = '2026-01-01';

type Traffic = { roundTrips: number; statements: string[] };

/**
 * The statement texts of the frontend messages of one connection. The first
 * message has no type byte, and a message can arrive in parts.
 */
function statementReader(found: (text: string) => void) {
  let held = Buffer.alloc(0);
  let started = false;
  return (chunk: Buffer): void => {
    held = Buffer.concat([held, chunk]);
    for (;;) {
      const head = started ? 1 : 0;
      if (held.length < head + 4) return;
      const size = head + held.readUInt32BE(head);
      if (held.length < size) return;
      const type = started ? String.fromCharCode(held[0] ?? 0) : '';
      const body = held.subarray(head + 4, size);
      held = held.subarray(size);
      started = true;
      if (type === 'Q') found(body.subarray(0, -1).toString('utf8'));
      if (type === 'P') {
        const name = body.indexOf(0);
        found(
          body.subarray(name + 1, body.indexOf(0, name + 1)).toString('utf8'),
        );
      }
      if (type === '') found('(new connection)');
    }
  };
}

/** Forwards to PostgreSQL, and holds each message of the server. */
async function delayProxy(target: URL) {
  const traffic: Traffic = { roundTrips: 0, statements: [] };
  const settings = { delayMs: 0 };
  const sockets = new Set<Socket>();
  const server = createServer({ noDelay: true }, (near) => {
    const far = connect({
      host: target.hostname,
      port: Number(target.port),
      noDelay: true,
    });
    let answered = true;
    const read = statementReader((text) => traffic.statements.push(text));
    near.on('data', (chunk: Buffer) => {
      if (answered) traffic.roundTrips += 1;
      answered = false;
      if (given.trace) read(chunk);
      const forward = (): void => {
        if (!far.destroyed) far.write(chunk);
      };
      if (settings.delayMs === 0) forward();
      else setTimeout(forward, settings.delayMs);
    });
    far.on('data', (chunk) => {
      answered = true;
      near.write(chunk);
    });
    for (const [socket, peer] of [
      [near, far],
      [far, near],
    ] as const) {
      sockets.add(socket);
      socket.on('error', () => peer.destroy());
      socket.on('close', () => {
        sockets.delete(socket);
        peer.destroy();
      });
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string')
    throw new Error('The proxy has no port.');
  return {
    port: address.port,
    settings,
    /** The traffic since the last call. */
    take(): Traffic {
      const taken = { ...traffic };
      traffic.roundTrips = 0;
      traffic.statements = [];
      return taken;
    },
    async close(): Promise<void> {
      for (const socket of sockets) socket.destroy();
      server.close();
      await once(server, 'close');
    },
  };
}

function through(url: string, proxyPort: number): string {
  const result = new URL(url);
  result.hostname = '127.0.0.1';
  result.port = String(proxyPort);
  return result.href;
}

function noNumbers(): number[] {
  return [];
}

/** The nearest rank percentile of the samples. */
function percentile(values: readonly number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil(fraction * sorted.length) - 1);
  return Number((sorted[index] ?? 0).toFixed(1));
}

function summary(times: readonly number[]) {
  return {
    p50: percentile(times, 0.5),
    p95: percentile(times, 0.95),
    p99: percentile(times, 0.99),
  };
}

function seedActor(accountId: string, workspaceId: string): Actor {
  const result = verifyActor(accountId, [
    { workspaceId, actions: ['read', 'write', 'history', 'purge'] },
  ]);
  if (!result.ok) throw new Error(`The seed failed: ${result.error.code}`);
  return result.value;
}

/** Writes the notes of one workspace through the production core. */
async function seedNotes(
  store: ReturnType<typeof openWorkspaceStore>,
  actor: Actor,
  workspaceId: string,
): Promise<void> {
  for (let start = 0; start < notes; start += maxFilesPerChangeset) {
    const size = Math.min(maxFilesPerChangeset, notes - start);
    const revisions = Array.from({ length: size }, (_, index) => {
      const number = String(start + index).padStart(4, '0');
      return {
        id: randomUUID(),
        fileId: randomUUID(),
        parents: [],
        path: `folder-${number.slice(-2)}/note-${number}.md`,
        deleted: false,
        content: workspaceText(
          `# Note ${number}\n\n${'A line of plain text for the note.\n'.repeat(40)}`,
          1,
        ),
        clientTime: '2026-10-02T00:00:00.000Z',
        message: null,
        restoredFrom: null,
      };
    });
    const mutationId = randomUUID();
    const accepted = await commitChangeset(
      store,
      actor,
      {
        workspaceId,
        mutationId,
        deviceId: 'performance-round-trips',
        expectedHeads: Object.fromEntries(
          revisions.map((entry) => [entry.fileId, null]),
        ),
        revisions,
      },
      `round-trips-${mutationId}`,
    );
    if (!accepted.ok)
      throw new Error(`The seed failed: ${accepted.error.code}`);
  }
}

function member(value: unknown, ...path: (string | number)[]): unknown {
  let current = value;
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}

function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('The answer holds no text.');
  return value;
}

const name = `notesapp_test_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
const migrationUrl = await createTestDatabase(testDatabaseUrl, name);
const storageRoot = await mkdtemp(join(tmpdir(), 'tidynotebook-perf-trips-'));
const proxy = await delayProxy(new URL(migrationUrl));
let server: ChildProcess | undefined;
try {
  const documents = createDocumentService();
  await runMigrations({
    documents,
    databaseUrl: migrationUrl,
    runtimePassword: testRuntimePassword,
    authPassword: testAuthPassword,
  });
  const runtimeUrl = withCredentials(
    migrationUrl,
    runtimeRole,
    testRuntimePassword,
  );
  const authUrl = withCredentials(migrationUrl, authRole, testAuthPassword);
  const origin = `http://127.0.0.1:${String(port)}`;
  const environment = {
    TIDYNOTEBOOK_ORIGIN: origin,
    TIDYNOTEBOOK_HOST: '127.0.0.1',
    TIDYNOTEBOOK_PORT: String(port),
    TIDYNOTEBOOK_DATABASE_URL: through(runtimeUrl, proxy.port),
    TIDYNOTEBOOK_AUTH_DATABASE_URL: through(authUrl, proxy.port),
    TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
    TIDYNOTEBOOK_AUTH_SECRET: randomBytes(32).toString('base64url'),
    TIDYNOTEBOOK_LOG_LEVEL: 'warn',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
    TIDYNOTEBOOK_RATE_LIMIT_MAX: '1000000',
    TIDYNOTEBOOK_BREACH_CHECK: 'off',
    TIDYNOTEBOOK_SHUTDOWN_GRACE_MS: '0',
    TIDYNOTEBOOK_TERMS_URL: 'https://notes.invalid/terms',
    TIDYNOTEBOOK_TERMS_VERSION: legalVersion,
    TIDYNOTEBOOK_PRIVACY_URL: 'https://notes.invalid/privacy',
    TIDYNOTEBOOK_PRIVACY_VERSION: legalVersion,
  };
  await bootstrapOwner({
    config: loadServerConfig(environment),
    email,
    name: 'Round trips owner',
    password,
  });
  const child = spawn(process.execPath, ['apps/server/dist/main.js'], {
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => !/^(TIDYNOTEBOOK|NOTESAPP)_/.test(key),
        ),
      ),
      ...environment,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  server = child;
  await new Promise<void>((resolve, reject) => {
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (line.startsWith('Tidy Notebook: listening on ')) resolve();
    });
    child.once('exit', () => {
      reject(new Error('The server stopped before it listened.'));
    });
  });

  let cookie = '';
  const call = async (
    method: string,
    path: string,
    body?: unknown,
  ): Promise<Response> => {
    const response = await fetch(`${origin}${path}`, {
      method,
      headers: {
        origin,
        cookie,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok)
      throw new Error(
        `${method} ${path} answered ${String(response.status)}: ${await response.text()}`,
      );
    return response;
  };
  const answer = async (
    method: string,
    path: string,
    body?: unknown,
  ): Promise<unknown> => {
    const content = await (await call(method, path, body)).text();
    return content === '' ? null : JSON.parse(content);
  };

  const signed = await call('POST', '/api/auth/sign-in/email', {
    email,
    password,
  });
  cookie = signed.headers
    .getSetCookie()
    .map((value) => value.split(';')[0] ?? '')
    .filter((value) => !value.endsWith('='))
    .join('; ');
  await call('POST', '/api/account/consent', {
    termsVersion: legalVersion,
    privacyVersion: legalVersion,
  });
  const accountId = text(
    member(await answer('GET', '/api/account'), 'accountId'),
  );
  const workspaceId = text(
    member(
      await answer('GET', '/api/workspaces'),
      'workspaces',
      0,
      'workspaceId',
    ),
  );
  const base = `/api/workspaces/${workspaceId}`;

  const store = openWorkspaceStore(runtimeUrl, documents, { poolSize: 2 });
  try {
    await seedNotes(store, seedActor(accountId, workspaceId), workspaceId);
    for (let index = 0; index < otherWorkspaces; index += 1) {
      const other = randomUUID();
      const owner = randomUUID();
      await provisionAccounts(migrationUrl, [owner]);
      await provisionWorkspace(migrationUrl, {
        workspaceId: other,
        name: `other ${String(index)}`,
        members: [{ accountId: owner, role: 'owner' }],
      });
      await seedNotes(store, seedActor(owner, other), other);
    }
  } finally {
    await store.close();
  }
  const makeTask = async (index: number) => {
    const id = randomUUID();
    const occurrenceId = randomUUID();
    await call('POST', `${base}/tasks`, {
      mutationId: randomUUID(),
      deviceId: 'performance',
      id,
      occurrenceId,
      position: `a${String(index).padStart(6, '0')}V`,
      title: `Task ${String(index)}`,
    });
    return { id, occurrenceId };
  };
  for (let index = 0; index < tasks; index += 1) await makeTask(index);
  const snapshot = await answer('POST', `${base}/sync/snapshots`, {
    syncVersion: syncProtocolVersion,
  });
  let cursor = text(member(snapshot, 'cursor'));
  const page = await answer('GET', `${base}/files?limit=50`);
  const heads = Array.from({ length: snapshotRevisionBatchSize }, (_, index) =>
    text(member(page, 'files', index, 'headRevisionId')),
  );

  type Route = {
    readonly name: string;
    /** Work before the timed request, such as the task that it completes. */
    readonly prepare?: () => Promise<() => Promise<unknown>>;
    readonly run?: () => Promise<unknown>;
    /**
     * The busy table leaves the route out. Snapshot starts that never pause
     * can use up the retries of a serialization failure.
     */
    readonly alone?: boolean;
  };
  const get = (path: string) => () => answer('GET', path);
  const routes: readonly Route[] = [
    { name: 'GET sync/protocol', run: get('/api/sync/protocol') },
    { name: 'GET setup', run: get('/api/setup') },
    { name: 'GET ready', run: get('/api/ready') },
    { name: 'GET account', run: get('/api/account') },
    {
      name: 'GET workspace-invitations',
      run: get('/api/account/workspace-invitations'),
    },
    { name: 'GET workspaces', run: get('/api/workspaces') },
    { name: 'GET members', run: get(`${base}/members`) },
    {
      name: 'GET sync/changes',
      run: async () => {
        const changes = await answer(
          'GET',
          `${base}/sync/changes?cursor=${encodeURIComponent(cursor)}&version=${String(syncProtocolVersion)}`,
        );
        cursor = text(member(changes, 'nextCursor'));
      },
    },
    {
      name: 'GET sync/revisions',
      run: get(`${base}/sync/revisions?ids=${heads.join(',')}`),
    },
    { name: 'GET files', run: get(`${base}/files`) },
    { name: 'GET tasks', run: get(`${base}/tasks`) },
    { name: 'GET tasks/count', run: get(`${base}/tasks/count`) },
    {
      name: 'POST sync/snapshots',
      alone: true,
      run: () =>
        answer('POST', `${base}/sync/snapshots`, {
          syncVersion: syncProtocolVersion,
        }),
    },
    {
      name: 'POST tasks/completions',
      prepare: async () => {
        const task = await makeTask(tasks);
        return () =>
          answer('POST', `${base}/tasks/${task.id}/completions`, {
            mutationId: randomUUID(),
            deviceId: 'performance',
            seenRevision: 1,
            occurrenceId: task.occurrenceId,
            completionId: randomUUID(),
          });
      },
    },
  ];
  const timedRequest = async (route: Route): Promise<number> => {
    const request = route.prepare ? await route.prepare() : route.run;
    if (request === undefined) throw new Error('The route has no request.');
    proxy.take();
    const started = performance.now();
    await request();
    return performance.now() - started;
  };

  proxy.settings.delayMs = delayMs;
  const results = new Map<string, Record<string, unknown>>();
  for (const route of routes) {
    for (let index = 0; index < warmup; index += 1) await timedRequest(route);
    if (given.trace) {
      await timedRequest(route);
      process.stdout.write(
        `\n== ${route.name}\n${proxy
          .take()
          .statements.map((line) => `  ${line.replaceAll(/\s+/g, ' ')}`)
          .join('\n')}\n`,
      );
    }
  }
  const warm = new Map(
    routes.map((route) => [
      route.name,
      { times: noNumbers(), trips: noNumbers() },
    ]),
  );
  for (let index = 0; index < samples; index += 1)
    for (const route of routes) {
      const held = warm.get(route.name);
      held?.times.push(await timedRequest(route));
      held?.trips.push(proxy.take().roundTrips);
    }
  for (const [route, held] of warm)
    results.set(route, {
      roundTrips: percentile(held.trips, 0.5),
      warm: summary(held.times),
    });
  for (const route of routes) {
    if (route.alone === true) continue;
    const times: number[] = [];
    const rounds = Math.ceil(samples / busyConnections);
    if (samples > 0)
      await Promise.all(
        Array.from({ length: busyConnections }, async () => {
          for (let round = 0; round < rounds; round += 1)
            times.push(await timedRequest(route));
        }),
      );
    results.set(route.name, {
      ...results.get(route.name),
      busy: summary(times),
    });
  }
  const quiet = new Map(
    routes.map((route) => [
      route.name,
      { times: noNumbers(), trips: noNumbers() },
    ]),
  );
  for (let index = 0; index < quietSamples; index += 1)
    for (const route of routes) {
      const request = route.prepare ? await route.prepare() : route.run;
      await sleep(quietMs);
      proxy.take();
      const started = performance.now();
      await request?.();
      const held = quiet.get(route.name);
      held?.times.push(performance.now() - started);
      held?.trips.push(proxy.take().roundTrips);
    }
  if (quietSamples > 0)
    for (const [route, held] of quiet)
      results.set(route, {
        ...results.get(route),
        quietRoundTrips: percentile(held.trips, 0.5),
        quiet: summary(held.times),
      });
  process.stdout.write(
    given.json
      ? `${JSON.stringify({ delayMs, samples, quietSamples, routes: Object.fromEntries(results) })}\n`
      : `${[...results]
          .map(([route, result]) => `${route}: ${JSON.stringify(result)}`)
          .join('\n')}\n`,
  );
} finally {
  if (server?.exitCode === null && server.signalCode === null) {
    server.kill('SIGINT');
    await once(server, 'exit');
  }
  await proxy.close();
  await dropTestDatabase(testDatabaseUrl, name);
  await rm(storageRoot, { recursive: true, force: true });
}
