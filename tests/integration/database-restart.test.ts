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
  getAuthSession,
  getChanges,
  getReadiness,
  listWorkspaces,
  startSnapshot,
} from '@tidynotebook/api-client';
import { createApp, loadServerConfig } from '@tidynotebook/server';
import { OperationalError } from '@tidynotebook/core';
import {
  authRole,
  createDocumentService,
  openCoordination,
  openPool,
  openWorkspaceStore,
  provisionAccounts,
  runMigrations,
  runtimeRole,
  testAuthPassword,
  testRuntimePassword,
  withCredentials,
} from '@tidynotebook/storage-server';
import pg from 'pg';
import {
  databaseWorkloads,
  type ServerQueryLimits,
} from '../../packages/storage-server/dist/database-workloads.js';
import {
  ArchiveBackendUnconfirmedError,
  createTaskArchiveRecovery,
  openTaskArchive,
} from '../../packages/storage-server/dist/task-archive.js';
import { memberActor, openSession, testServerUrl } from './support/database.ts';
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

async function acceptedAt(connectionString: string): Promise<number | null> {
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 250,
    query_timeout: 250,
  });
  try {
    await client.connect();
    await client.query('select 1');
    return performance.now();
  } catch {
    return null;
  } finally {
    await client.end();
  }
}

await test(
  'PostgreSQL 16 stops a held cursor before the client can retry',
  { timeout: 75_000 },
  async (t) => {
    await using cleanup = new AsyncDisposableStack();
    const image =
      'postgres@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37';
    const container = `tidynotebook-restart-${randomUUID()}`;
    await exec('docker', ['pull', image], { cwd: repo, timeout: 45_000 });
    await docker(
      'run',
      '--detach',
      '--name',
      container,
      '--publish',
      `${host}::5432`,
      '--env',
      'POSTGRES_PASSWORD=postgres_test',
      '--tmpfs',
      '/var/lib/postgresql/data',
      image,
    );
    cleanup.defer(async () => {
      await docker('rm', '--force', '--volumes', container);
    });
    const published = await docker('port', container, '5432/tcp');
    const url = `postgres://postgres:postgres_test@${published}/postgres`;
    await until('PostgreSQL 16', async () => (await acceptedAt(url)) !== null);
    const observer = await openSession(url);
    cleanup.defer(() => observer.close());
    const version = await observer.query<{ server_version: string }>(
      'show server_version',
    );
    assert.match(version[0]?.server_version ?? '', /^16\./);
    await observer.query(
      "create role export_test login password 'export_test_password'",
    );
    const runtime = withCredentials(url, 'export_test', 'export_test_password');
    for (const scenario of ['cancel', 'terminate', 'survives'] as const) {
      const survives = scenario === 'survives';
      await t.test(
        {
          cancel: 'cancels the backend through a separate session',
          terminate: 'terminates a backend that ignores cancel',
          survives:
            'returns a retryable failure when cleanup times out and blocks overlap',
        }[scenario],
        async (subtest) => {
          const workloads: Readonly<{ exportCursor: ServerQueryLimits }> =
            databaseWorkloads;
          subtest.mock.property(workloads, 'exportCursor', {
            lockTimeoutMs: 50,
            statementTimeoutMs: 100,
          });
          const pool = openPool({
            connectionString: runtime,
            max: 1,
            connectionTimeoutMillis: 1000,
          });
          const control = openPool({
            connectionString: runtime,
            max: 1,
            statement_timeout: 5000,
          });
          subtest.after(async () => {
            await Promise.all([pool.end(), control.end()]);
          });
          const query: unknown = Reflect.get(pg.Client.prototype, 'query');
          assert.ok(typeof query === 'function');
          let cursorPid: unknown;
          let controlPid: unknown;
          let terminated = false;
          let slow = true;
          subtest.mock.method(
            pg.Client.prototype,
            'query',
            function (this: pg.Client, ...args: unknown[]) {
              const sql = args[0];
              if (typeof sql === 'string') {
                if (sql.startsWith('declare export_tasks')) {
                  cursorPid = Reflect.get(this, 'processID');
                  return Reflect.apply(query, this, [
                    `declare export_tasks scroll cursor with hold for
               select 1 as section, '{}'::text as value from pg_sleep(${slow ? '8' : '0'})
               where $1::uuid is not null`,
                    ...args.slice(1),
                  ]);
                }
                if (
                  sql.includes("set_config('client_connection_check_interval'")
                )
                  return Reflect.apply(query, this, [
                    sql.replace("'100ms'", "'10s'"),
                    ...args.slice(1),
                  ]);
                if (sql.startsWith('select pg_cancel_backend(pid)')) {
                  controlPid = Reflect.get(this, 'processID');
                  if (scenario !== 'cancel')
                    return Reflect.apply(query, this, [
                      sql.replace('pg_cancel_backend(pid)', 'false'),
                      ...args.slice(1),
                    ]);
                }
                if (sql.startsWith('select pg_terminate_backend(pid,')) {
                  terminated = true;
                  if (survives)
                    return Reflect.apply(query, this, [
                      sql.replace(
                        'pg_terminate_backend(pid, 500)',
                        '(select false from pg_sleep(3))',
                      ),
                      ...args.slice(1),
                    ]);
                }
              }
              return Reflect.apply(query, this, args);
            },
          );
          const workspaceId = randomUUID();
          const actor = memberActor(randomUUID(), workspaceId);
          const startedAt = performance.now();
          await assert.rejects(
            openTaskArchive(pool, control, actor, workspaceId),
            (error) =>
              error instanceof OperationalError && error.kind === 'unavailable',
          );
          assert.equal(typeof cursorPid, 'number');
          assert.equal(typeof controlPid, 'number');
          assert.notEqual(cursorPid, controlPid);
          assert.equal(terminated, scenario !== 'cancel');
          if (survives) {
            assert.ok(
              performance.now() - startedAt < 3500,
              'cleanup exceeded its deadline',
            );
            assert.deepEqual(
              await observer.query(
                "select pid from pg_stat_activity where pid = $1 and wait_event = 'PgSleep'",
                [cursorPid],
              ),
              [{ pid: cursorPid }],
            );
            const blockedPid = cursorPid;
            slow = false;
            const queuedAt = performance.now();
            const retries = Array.from({ length: 6 }, async () => {
              await assert.rejects(
                openTaskArchive(pool, control, actor, workspaceId),
                (error) =>
                  error instanceof OperationalError &&
                  error.kind === 'unavailable' &&
                  error.message ===
                    'A task export is already running for this workspace.',
              );
            });
            const otherWorkspace = randomUUID();
            const unrelated = openTaskArchive(
              pool,
              control,
              memberActor(actor.accountId, otherWorkspace),
              otherWorkspace,
            ).then((archive) => archive.close());
            await Promise.all([...retries, unrelated]);
            assert.ok(
              performance.now() - queuedAt < 1500,
              'export retries held the shared pool',
            );
            assert.deepEqual(
              await observer.query(
                "select pid from pg_stat_activity where pid = $1 and wait_event = 'PgSleep'",
                [blockedPid],
              ),
              [{ pid: blockedPid }],
            );
            await observer.query('select pg_terminate_backend($1, 2000)', [
              blockedPid,
            ]);
            const archive = await openTaskArchive(
              pool,
              control,
              actor,
              workspaceId,
            );
            await archive.close();
          } else {
            assert.deepEqual(
              await observer.query(
                'select pid from pg_stat_activity where pid = $1',
                [cursorPid],
              ),
              [],
            );
          }
        },
      );
    }

    await t.test(
      'a partitioned cursor keeps its reservation across recovery restart until PostgreSQL stops it',
      async (subtest) => {
        const db = new URL(url);
        db.pathname = '/notesapp_test_archive_fence';
        await observer.query('create database notesapp_test_archive_fence');
        await runMigrations({
          databaseUrl: db.href,
          runtimePassword: testRuntimePassword,
          authPassword: testAuthPassword,
          documents: createDocumentService(),
        });
        const accountId = randomUUID();
        const otherAccount = randomUUID();
        await provisionAccounts(db.href, [accountId, otherAccount]);
        const admin = await openSession(db.href);
        const proxy = await databaseProxy(Number(db.port));
        const controlProxy = await databaseProxy(Number(db.port));
        const direct = withCredentials(
          db.href,
          runtimeRole,
          testRuntimePassword,
        );
        const behindProxy = atPort(direct, proxy.port);
        const coordination = openCoordination(direct);
        const pool = openPool({ connectionString: behindProxy, max: 1 });
        const control = openPool({
          connectionString: atPort(direct, controlProxy.port),
          max: 1,
          connectionTimeoutMillis: 700,
        });
        const recovery = createTaskArchiveRecovery(control);
        const restartRoot = await mkdtemp(
          resolve(tmpdir(), 'tidynotebook-cursor-restart-'),
        );
        let replacement: Awaited<ReturnType<typeof createApp>> | undefined;
        const controller = new AbortController();
        subtest.after(async () => {
          controller.abort();
          await recovery.close();
          await replacement?.close();
          await Promise.all([proxy.close(), controlProxy.close()]);
          await Promise.all([
            pool.end(),
            control.end(),
            coordination.close(),
            admin.close(),
            rm(restartRoot, { recursive: true, force: true }),
          ]);
        });

        const job = randomUUID();
        const limits = { account: 1, installation: 1 };
        const reserve = (id: string, account: string) =>
          coordination.reserveArchiveJob(id, account, 60_000, limits, 0);
        const expire = () =>
          admin.query(
            "update archive_jobs set expires_at = clock_timestamp() - interval '1 second' where id = $1",
            [job],
          );
        assert.equal((await reserve(job, accountId)).state, 'reserved');
        await admin.query('select pg_advisory_lock(927241)');
        const query: unknown = Reflect.get(pg.Client.prototype, 'query');
        assert.ok(typeof query === 'function');
        subtest.mock.method(
          pg.Client.prototype,
          'query',
          function (this: pg.Client, ...args: unknown[]) {
            const sql = args[0];
            if (
              typeof sql !== 'string' ||
              !sql.startsWith('declare export_tasks')
            )
              return Reflect.apply(query, this, args);
            return Reflect.apply(query, this, [
              `declare export_tasks scroll cursor with hold for
           select 1 as section, '{}'::text as value from pg_advisory_xact_lock(927241)
           where $1::uuid is not null`,
              ...args.slice(1),
            ]);
          },
        );
        const activeCommit = async () =>
          (
            await admin.query(
              "select 1 from pg_stat_activity where datname = current_database() and usename = $1 and state = 'active' and query = 'commit' and wait_event_type = 'Lock'",
              [runtimeRole],
            )
          ).length === 1;
        const workspaceId = randomUUID();
        const opening = openTaskArchive(
          pool,
          control,
          memberActor(accountId, workspaceId),
          workspaceId,
          controller.signal,
          {
            id: job,
            lost: () => assert.fail('The export lost its archive reservation.'),
          },
          recovery.start,
        );
        const failure = opening.then(
          () => assert.fail('The export unexpectedly finished.'),
          (error: unknown) => {
            assert.ok(error instanceof ArchiveBackendUnconfirmedError);
            return error;
          },
        );
        void failure.catch(() => undefined);
        try {
          await until(
            'cursor materialization to reach the database lock',
            activeCommit,
          );
          const [backend] = await admin.query<{ pid: number; started: string }>(
            "select pid, backend_start::text as started from pg_stat_activity where datname = current_database() and usename = $1 and query = 'commit' and state = 'active'",
            [runtimeRole],
          );
          assert.ok(backend);
          assert.equal(await coordination.renewArchiveJob(job, 60_000), true);
          proxy.partition();
          controlProxy.stall();
          controller.abort();
          const refused = await failure;
          await expire();
          await coordination.releaseArchiveJob(job);
          await coordination.dueArchiveDeletes(new Date());
          assert.equal(await activeCommit(), true);
          assert.equal(
            (await reserve(randomUUID(), accountId)).state,
            'account',
          );
          assert.equal(
            (await reserve(randomUUID(), otherAccount)).state,
            'installation',
          );
          const renewed = Promise.withResolvers<boolean>();
          let originalReleased = false;
          assert.ok(refused.recover);
          refused.recover({
            renew: async () => {
              const result = await coordination.renewArchiveJob(job, 60_000);
              renewed.resolve(result);
              return result;
            },
            release: async () => {
              originalReleased = true;
              await coordination.releaseArchiveJob(job);
            },
          });
          assert.equal(await renewed.promise, true);
          await until(
            'the termination retry to encounter the partition',
            () => controlProxy.stalled() >= 2,
          );
          assert.equal(await activeCommit(), true);
          await recovery.close();
          assert.equal(originalReleased, false);
          // Simulate the lease reaching its expiry while the control path is still cut.
          await expire();
          const stalledBeforeRestart = controlProxy.stalled();
          replacement = await createApp(
            loadServerConfig({
              ...testEnvironment(restartRoot),
              TIDYNOTEBOOK_DATABASE_URL: atPort(direct, controlProxy.port),
              TIDYNOTEBOOK_AUTH_DATABASE_URL: withCredentials(
                db.href,
                authRole,
                testAuthPassword,
              ),
            }),
          );
          await until(
            'the replacement recovery owner to reach the partition',
            () => controlProxy.stalled() > stalledBeforeRestart,
          );
          assert.equal(await activeCommit(), true);
          assert.equal(
            (await reserve(randomUUID(), accountId)).state,
            'account',
          );
          assert.equal(
            (await reserve(randomUUID(), otherAccount)).state,
            'installation',
          );
          controlProxy.restore();
          await until(
            'the replacement to release the original reservation',
            async () =>
              (
                await admin.query('select id from archive_jobs where id = $1', [
                  job,
                ])
              ).length === 0,
          );
          assert.deepEqual(
            await admin.query(
              'select pid from pg_stat_activity where pid = $1 and backend_start = $2::timestamptz',
              [backend.pid, backend.started],
            ),
            [],
          );
        } finally {
          await admin.query('select pg_advisory_unlock(927241)');
        }
        const successor = randomUUID();
        assert.equal(
          (await reserve(successor, otherAccount)).state,
          'reserved',
        );
        await coordination.releaseArchiveJob(successor);
      },
    );
  },
);

async function databaseProxy(port: number) {
  const sockets = new Set<Socket>();
  const forwarded = new Map<Socket, Socket>();
  const partitioned = new WeakSet<Socket>();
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
    forwarded.set(upstream, incoming);
    incoming.once('close', () => {
      if (!partitioned.has(upstream)) upstream.destroy();
    });
    upstream.once('close', () => {
      forwarded.delete(upstream);
      incoming.destroy();
    });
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
    partition: () => {
      stallNewConnections = true;
      for (const [upstream, incoming] of forwarded) {
        partitioned.add(upstream);
        incoming.unpipe(upstream);
        upstream.unpipe(incoming);
        incoming.resume();
        upstream.resume();
      }
    },
    stallReplies: () => {
      const blocked = [...forwarded];
      for (const [upstream, incoming] of blocked) {
        upstream.unpipe(incoming);
        upstream.resume();
      }
      return () => {
        for (const [, incoming] of blocked) incoming.destroy();
      };
    },
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await promisify(listener.close.bind(listener))();
    },
  };
}

type Sample = {
  readonly status: number;
  readonly code: string | null;
  readonly start: number;
  readonly end: number;
};

function failuresThroughRecovery(
  samples: readonly Sample[],
  restartAt: number,
  recoveredAt: number,
): Sample[] {
  return samples.filter(
    ({ start, end, status }) =>
      status === 503 && end >= restartAt && start < recoveredAt,
  );
}

await test('restart assertions include failures after PostgreSQL is ready', () => {
  const availableAt = 100;
  const recoveredAt = 200;
  const outage = {
    status: 503,
    code: 'storage_unavailable',
    start: 70,
    end: 95,
  };
  const recovery = {
    status: 503,
    code: 'internal_error',
    start: 110,
    end: 180,
  };
  const later = {
    status: 503,
    code: 'storage_unavailable',
    start: 250,
    end: 280,
  };
  assert.ok(recovery.start > availableAt);
  assert.deepEqual(
    failuresThroughRecovery([outage, recovery, later], 50, recoveredAt),
    [outage, recovery],
  );
});

type Request = (signal: AbortSignal) => Promise<{
  response?: Response;
  error?: unknown;
}>;

async function sample(request: Request): Promise<Sample> {
  const start = performance.now();
  const { response, error } = await request(AbortSignal.timeout(6000));
  const code =
    error !== null &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string'
      ? error.code
      : null;
  return { status: response?.status ?? 0, code, start, end: performance.now() };
}

function monitor(name: string, concurrency: number, request: Request) {
  let stopped = false;
  const workers = Array.from({ length: concurrency }, (): Sample[] => []);
  const requests = Promise.allSettled(
    workers.map(async (samples) => {
      while (!stopped) {
        samples.push(await sample(request));
        await delay(25);
      }
    }),
  );
  return {
    name,
    workers,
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
    const container = `tidynotebook-restart-${randomUUID()}`;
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
    await until(
      'the test database to start',
      async () => (await acceptedAt(migrationUrl)) !== null,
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
    const probeUrl = new URL(atPort(database, proxy.port));
    probeUrl.searchParams.set('query_timeout', '1300');
    probeUrl.searchParams.set('statement_timeout', '0');
    const store = openWorkspaceStore(probeUrl.href, createDocumentService());
    try {
      assert.equal((await store.probeDatabase()).reachable, true);
      proxy.stallReplies();
      const start = performance.now();
      assert.equal((await store.probeDatabase()).reachable, false);
      assert.ok(performance.now() - start < 1000);
      assert.equal((await store.probeDatabase()).reachable, true);
    } finally {
      await store.close();
    }
    const storageRoot = await mkdtemp(
      resolve(tmpdir(), 'tidynotebook-db-restart-'),
    );
    cleanup.defer(() => rm(storageRoot, { recursive: true, force: true }));
    const config = loadServerConfig({
      ...testEnvironment(storageRoot),
      TIDYNOTEBOOK_DATABASE_URL: atPort(database, proxy.port),
      TIDYNOTEBOOK_AUTH_DATABASE_URL: atPort(auth, proxy.port),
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
    const cursor = snapshot.data.cursor;
    const authorization = { authorization: `Bearer ${key.data.token}` };
    const changes =
      (credentials: Record<string, string>) => (signal: AbortSignal) =>
        getChanges({
          headers: credentials,
          path: { workspaceId: workspace.workspaceId },
          query: { cursor },
          signal,
        });
    const warm = await changes(authorization)(AbortSignal.timeout(6000));
    assert.equal(warm.response?.status, 200, JSON.stringify(warm.error));

    const readiness: Request = (signal) => getReadiness({ signal });
    const session: Request = (signal) => getAuthSession({ headers, signal });
    const apiKey = changes(authorization);
    assert.equal((await sample(readiness)).status, 200);
    assert.equal((await sample(session)).status, 200);
    const closeStalledSockets = proxy.stallReplies();
    try {
      function assertUnavailable(result: Sample): void {
        assert.equal(result.status, 503);
        assert.equal(result.code, 'storage_unavailable');
        assert.ok(result.end - result.start < 1500, JSON.stringify(result));
      }
      const requests = Promise.all([sample(session), sample(apiKey)]);
      const unavailable = await sample(readiness);
      assert.equal(unavailable.status, 503);
      assert.equal((await sample(readiness)).status, 200);
      for (const result of await requests) assertUnavailable(result);
      assert.equal((await sample(session)).status, 200);
      // Sync uses an identity connection and a workspace connection in turn.
      await until('API-key sync to replace stalled connections', async () => {
        const result = await sample(apiKey);
        if (result.status === 200) return true;
        assertUnavailable(result);
        return false;
      });
    } finally {
      closeStalledSockets();
    }

    const monitors = [
      monitor('Readiness', 1, readiness),
      monitor('API key', 2, apiKey),
      monitor('Browser session', 2, changes(headers)),
      monitor('Public session endpoint', 1, session),
    ];
    for (const { done } of monitors) cleanup.defer(done);
    const lanes = monitors.flatMap(({ name, workers }) =>
      workers.map((samples) => ({ name, samples })),
    );
    await until('every worker to serve traffic before the restart', () =>
      lanes.every(
        ({ samples }) =>
          samples.filter(({ status }) => status === 200).length >= 2,
      ),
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
        const accepted = await acceptedAt(database);
        if (accepted === null) return false;
        availableAt = accepted;
        proxy.restore();
        return true;
      }),
    ]);

    const recovered = (samples: Sample[]) =>
      samples.find(({ end, status }) => end >= availableAt && status === 200);
    await until('every worker to recover', () =>
      lanes.every(({ samples }) => recovered(samples) !== undefined),
    );
    await Promise.all(monitors.map(({ done }) => done()));

    for (const { name, samples } of lanes) {
      const firstSuccess = recovered(samples);
      assert.ok(firstSuccess);
      const failed = failuresThroughRecovery(
        samples,
        restartAt,
        firstSuccess.end,
      );
      const recoveryMs = Math.round(firstSuccess.end - availableAt);
      const longestFailureMs = Math.round(
        failed.reduce(
          (longest, { start, end }) => Math.max(longest, end - start),
          0,
        ),
      );
      t.diagnostic(
        `${name} recovered in ${recoveryMs} ms. Longest failed request was ${longestFailureMs} ms.`,
      );
      assert.deepEqual(
        samples.filter(({ status }) => status !== 200 && status !== 503),
        [],
        `${name} returned an unexpected response.`,
      );
      assert.ok(
        failed.some(({ start }) => start < availableAt),
        `${name} did not observe the outage.`,
      );
      if (name !== 'Readiness')
        assert.ok(
          failed.every(({ code }) => code === 'storage_unavailable'),
          name,
        );
      assert.ok(
        recoveryMs <= (name === 'Readiness' ? 1000 : 1250),
        `${name} recovery took ${recoveryMs} ms.`,
      );
      assert.ok(
        longestFailureMs <= 1500,
        `${name} failed after ${longestFailureMs} ms.`,
      );
    }
  },
);
