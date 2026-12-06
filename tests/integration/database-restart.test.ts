import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createConnection, createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import {
  configureClient,
  createApiKey,
  createOwner,
  listWorkspaces,
  startSnapshot,
} from '@notesapp/api-client';
import { createApp, loadServerConfig } from '@notesapp/server';
import {
  authRole,
  createDocumentService,
  runMigrations,
  runtimeRole,
  testAuthPassword,
  testRuntimePassword,
  withCredentials,
} from '@notesapp/storage-server';
import pg from 'pg';
import { testServerUrl } from './support/database.ts';
import { testEnvironment } from './support/server.ts';

const exec = promisify(execFile);
const repo = resolve(import.meta.dirname, '../..');
const host = '127.0.0.1';

async function docker(...args: string[]): Promise<string> {
  const result = await exec('docker', args, { cwd: repo, timeout: 20_000 });
  return result.stdout.trim();
}

function atPort(url: string, port: string): string {
  const address = new URL(url);
  address.port = port;
  return address.href;
}

async function until(
  description: string,
  condition: () => boolean | Promise<boolean>,
): Promise<void> {
  const deadline = performance.now() + 8000;
  while (performance.now() < deadline) {
    if (await condition()) return;
    await delay(20);
  }
  assert.fail(`Timed out waiting for ${description}.`);
}

async function acceptsConnections(connectionString: string): Promise<boolean> {
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 250,
    query_timeout: 250,
  });
  try {
    await client.connect();
    await client.query('select 1');
    return true;
  } catch {
    return false;
  } finally {
    await client.end();
  }
}

async function databaseProxy(port: number) {
  const sockets = new Set<Socket>();
  let stallNewConnections = false;
  let stalled = 0;
  const track = (socket: Socket) => {
    sockets.add(socket);
    socket.once('error', () => socket.destroy());
    socket.once('close', () => sockets.delete(socket));
  };
  const listener = createServer((incoming) => {
    track(incoming);
    if (stallNewConnections) {
      // Accept TCP without answering the PostgreSQL startup message. A client
      // on this path must close its socket before it can try the restored path.
      stalled += 1;
      incoming.resume();
      return;
    }
    const upstream = createConnection({ host, port });
    track(upstream);
    incoming.once('close', () => upstream.destroy());
    upstream.once('close', () => incoming.destroy());
    incoming.pipe(upstream).pipe(incoming);
  });
  listener.listen(0, host);
  await once(listener, 'listening');
  const address = listener.address();
  assert.ok(address !== null && typeof address !== 'string');
  return {
    port: String(address.port),
    stall: () => {
      stallNewConnections = true;
    },
    restore: () => {
      stallNewConnections = false;
    },
    stalled: () => stalled,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await promisify(listener.close.bind(listener))();
    },
  };
}

type Sample = {
  readonly status: number;
  readonly start: number;
  readonly end: number;
};

async function sample(
  origin: string,
  path: string,
  headers: Record<string, string>,
): Promise<Sample> {
  const start = performance.now();
  const reply = await fetch(new URL(path, origin), {
    headers,
    signal: AbortSignal.timeout(6000),
  });
  await reply.arrayBuffer();
  return { status: reply.status, start, end: performance.now() };
}

function monitor(
  origin: string,
  path: string,
  concurrency: number,
  headers: Record<string, string> = {},
) {
  let stopped = false;
  const samples: Sample[] = [];
  const requests = Promise.allSettled(
    Array.from({ length: concurrency }, async () => {
      while (!stopped) {
        samples.push(await sample(origin, path, headers));
        await delay(25);
      }
    }),
  );
  return {
    samples,
    done: async () => {
      stopped = true;
      for (const result of await requests) {
        if (result.status === 'rejected') throw result.reason;
      }
    },
  };
}

await test(
  'Core recovers from a PostgreSQL restart under load',
  { timeout: 90_000 },
  async (t) => {
    await using cleanup = new AsyncDisposableStack();
    const container = `notesapp-restart-${randomUUID()}`;
    const image = await docker(
      'compose',
      '-f',
      'compose.test.yaml',
      'config',
      '--images',
      'postgres',
    );
    await docker(
      'run',
      '--detach',
      '--name',
      container,
      '--publish',
      `${host}::5432`,
      '--env',
      'POSTGRES_PASSWORD=postgres_test',
      '--mount',
      `type=bind,src=${resolve(repo, 'tools/test-database/init.sql')},dst=/docker-entrypoint-initdb.d/10-init.sql,readonly`,
      '--entrypoint',
      'sh',
      image,
      '-c',
      'docker-entrypoint.sh postgres & exec sleep infinity',
    );
    cleanup.defer(async () => {
      await docker('rm', '--force', '--volumes', container);
    });
    const published = await docker('port', container, '5432/tcp');
    const port = published.match(/^127\.0\.0\.1:(\d+)$/)?.[1];
    assert.ok(port, published);
    const migrationUrl = atPort(testServerUrl(), port);
    await until('the test database to start', () =>
      acceptsConnections(migrationUrl),
    );
    await runMigrations({
      databaseUrl: migrationUrl,
      runtimePassword: testRuntimePassword,
      authPassword: testAuthPassword,
      documents: createDocumentService(),
    });

    const database = withCredentials(
      migrationUrl,
      runtimeRole,
      testRuntimePassword,
    );
    const auth = withCredentials(migrationUrl, authRole, testAuthPassword);
    const proxy = await databaseProxy(Number(port));
    cleanup.defer(proxy.close);
    const storageRoot = await mkdtemp(
      resolve(tmpdir(), 'notesapp-db-restart-'),
    );
    cleanup.defer(() => rm(storageRoot, { recursive: true, force: true }));
    const config = loadServerConfig({
      ...testEnvironment(storageRoot),
      NOTESAPP_DATABASE_URL: atPort(database, proxy.port),
      NOTESAPP_AUTH_DATABASE_URL: atPort(auth, proxy.port),
    });
    const app = await createApp(config);
    cleanup.defer(() => app.close());
    const origin = await app.listen({ host, port: 0 });
    configureClient(origin, undefined);
    const owner = await createOwner({
      headers: { origin: config.origin },
      body: { email: 'owner@notes.invalid', password: 'owner-password-123456' },
    });
    assert.equal(owner.response?.status, 201);
    const cookie = owner.response.headers
      .getSetCookie()
      .map((entry) => entry.split(';', 1)[0])
      .join('; ');
    const headers = { origin: config.origin, cookie };
    const listed = await listWorkspaces({ headers });
    const workspace = listed.data?.workspaces[0];
    assert.ok(workspace);
    const key = await createApiKey({ headers, body: { name: 'Restart load' } });
    assert.ok(key.data?.token);

    const snapshot = await startSnapshot({
      headers,
      path: { workspaceId: workspace.workspaceId },
      body: { syncVersion: 1 },
    });
    assert.ok(snapshot.data?.cursor, JSON.stringify(snapshot.error));
    const path = `/api/workspaces/${workspace.workspaceId}/sync/changes?cursor=${snapshot.data.cursor}`;
    const authorization = { authorization: `Bearer ${key.data.token}` };
    const warm = await fetch(new URL(path, origin), {
      headers: authorization,
      signal: AbortSignal.timeout(6000),
    });
    const body = await warm.text();
    assert.equal(warm.status, 200, body);

    const readiness = monitor(origin, '/api/ready', 1);
    cleanup.defer(readiness.done);
    const traffic = monitor(origin, path, 4, authorization);
    cleanup.defer(traffic.done);
    await until(
      'readiness and user traffic before the restart',
      () =>
        readiness.samples.some(({ status }) => status === 200) &&
        traffic.samples.filter(({ status }) => status === 200).length >= 8,
    );

    proxy.stall();
    const restartAt = performance.now();
    await docker(
      'exec',
      '--user',
      'postgres',
      container,
      'pg_ctl',
      'stop',
      '-w',
      '-m',
      'fast',
    );
    await until(
      'connection attempts during the outage',
      () => proxy.stalled() >= 5,
    );
    const starting = docker(
      'exec',
      '--user',
      'postgres',
      container,
      'sh',
      '-c',
      'pg_ctl start -w -l "$PGDATA/restart.log"',
    );
    let availableAt = 0;
    await Promise.all([
      starting,
      until('PostgreSQL to accept connections again', async () => {
        if (!(await acceptsConnections(database))) return false;
        availableAt = performance.now();
        proxy.restore();
        return true;
      }),
    ]);

    const recovered = (samples: Sample[]) =>
      samples.find(({ end, status }) => end >= availableAt && status === 200);
    await until(
      'Core to recover',
      () =>
        recovered(readiness.samples) !== undefined &&
        recovered(traffic.samples) !== undefined,
    );
    await Promise.all([readiness.done(), traffic.done()]);
    const ready = recovered(readiness.samples);
    const serving = recovered(traffic.samples);
    assert.ok(ready && serving);
    const failed = traffic.samples.filter(
      ({ end, status }) => end >= restartAt && status === 503,
    );
    const longestFailure = failed.reduce(
      (longest, { start, end }) => Math.max(longest, end - start),
      0,
    );
    const readinessRecovery = Math.round(ready.end - availableAt);
    const trafficRecovery = Math.round(serving.end - availableAt);
    t.diagnostic(
      `Readiness recovered in ${readinessRecovery} ms. User traffic recovered in ${trafficRecovery} ms. Longest failed request was ${Math.round(longestFailure)} ms.`,
    );
    assert.ok(
      readiness.samples.some(
        ({ end, status }) => end >= restartAt && status === 503,
      ),
    );
    assert.ok(failed.length > 0, 'User traffic observed the outage.');
    assert.deepEqual(
      traffic.samples.filter(({ status }) => status !== 200 && status !== 503),
      [],
    );
    assert.ok(
      readinessRecovery <= 1000,
      `Readiness recovery took ${readinessRecovery} ms.`,
    );
    assert.ok(
      trafficRecovery <= 1250,
      `User traffic recovery took ${trafficRecovery} ms.`,
    );
    assert.ok(
      longestFailure <= 1500,
      `A failed request took ${Math.round(longestFailure)} ms.`,
    );
  },
);
