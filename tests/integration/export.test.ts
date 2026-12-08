/**
 * Export of one note and of the whole workspace, against a real server.
 *
 * Every call goes through a generated operation. The archive is read back
 * with a small reader that walks the central directory, so the checks prove
 * that a real ZIP reader finds the notes at their paths and the referenced
 * image with its exact bytes.
 *
 * Start the database service first:
 *
 * ```sh
 * sudo -n docker compose -f compose.test.yaml up -d --wait
 * ```
 */
import assert from 'node:assert/strict';
import {
  firstSave,
  saveForHead,
  deletionForHead,
  useDocumentHeaders,
} from './support/documents.ts';
import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, statfs } from 'node:fs/promises';
import { get, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { PassThrough } from 'node:stream';
import { crc32 } from 'node:zlib';
import pg from 'pg';
import {
  configureClient,
  createFile,
  createWorkspace,
  deleteFile,
  deleteWorkspace,
  exportNote,
  exportWorkspace,
  finalizeAttachment,
  exportWorkspaceAddress,
  getAccount,
  startWorkspaceImport,
  sendWorkspaceImportPart,
  completeWorkspaceImport,
  inspectWorkspaceExport,
  listWorkspaces,
  updateFile,
  uploadAttachment,
} from '@notesapp/api-client';
import {
  archiveJobsPerInstallation,
  bootstrapOwner,
  coordinatedArchiveJobs,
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
  ArchiveBackendUnconfirmedError,
  createDocumentService,
  openAttachmentStore,
  openCoordination,
  openFileObjectStore,
  taskArchiveRecoveryMs,
  openIdentityStore,
  importKey,
  openWorkspaceStore,
  provisionAccounts,
  WorkspaceUnavailableError,
} from '@notesapp/storage-server';
import {
  commitChangeset,
  importPartBytes,
  maxArchiveBytes,
  maxImportParts,
  maxArchiveEntries,
  maxFilesPerChangeset,
  maxPathBytes,
  maxSegmentBytes,
  workspaceText,
} from '@notesapp/core';
import sharp from 'sharp';
import {
  createDisposableDatabase,
  limitAccountTo,
  memberActor,
  openSession,
  seedWorkspace,
} from './support/database.ts';
import {
  archiveNotes,
  archivePlanById,
  archivePlanByPath,
} from '../../packages/storage-server/dist/archive-queries.js';
import { importArchive } from './support/import.ts';
import { readArchive, storedArchive } from './support/zip.ts';
import {
  archiveDiagnostics,
  exportCalls,
} from './support/archive-diagnostics.ts';
import { startTestServer } from './support/server.ts';
import { signInForSetup } from './support/session.ts';

/** The HTTP response of a generated call, or a clear test failure. */
function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

/** The headers of a browser request. A write also names the origin. */
function browser(cookie: string): Record<string, string> {
  return { origin: 'http://127.0.0.1', cookie };
}

/** The archive bytes of an export answer, or a test failure. */
async function archiveBytes(
  data: Blob | File | undefined,
): Promise<Buffer<ArrayBuffer>> {
  assert.ok(data !== undefined, 'the export answered with no archive');
  return Buffer.from(await data.arrayBuffer());
}

const metadataPaths = [
  '.tidynotebook/manifest.json',
  '.tidynotebook/tasks.json',
];
const database = await createDisposableDatabase();
const diagnostics = archiveDiagnostics(database.migrationUrl);
const storageRoot = await mkdtemp(join(tmpdir(), 'notesapp-export-test-'));
const identity = openIdentityStore(database.runtimeUrl);
const content = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  { poolSize: 4 },
);
const attachments = openAttachmentStore(
  database.runtimeUrl,
  openFileObjectStore(storageRoot),
  {
    poolSize: 4,
  },
);
const coordination = openCoordination(database.runtimeUrl, { poolSize: 2 });

/** Reads one property of an unknown value without asserting its shape. */
function readProperty(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  return Object.fromEntries(Object.entries(value))[key];
}

/** The idle bound of a streamed body on this test deployment. */
const bodyIdleTimeoutMs = 1500;

/** The environment of this test deployment. */
function environment(): Record<string, string> {
  return {
    NOTESAPP_ORIGIN: 'http://127.0.0.1',
    NOTESAPP_DATABASE_URL: database.runtimeUrl,
    NOTESAPP_AUTH_DATABASE_URL: database.authUrl,
    NOTESAPP_STORAGE_ROOT: storageRoot,
    NOTESAPP_AUTH_SECRET: 'export-test-secret-value-0123456789abcdef',
    NOTESAPP_ADDITIONAL_ORIGINS: 'http://localhost',
    NOTESAPP_LOG_LEVEL: 'warn',
    NOTESAPP_MAX_BODY_BYTES: '8388608',
    NOTESAPP_MAX_HEADER_BYTES: '16384',
    NOTESAPP_REQUEST_TIMEOUT_MS: '60000',
    // Short enough to keep the slow import test quick, and far longer than
    // the gap between two chunks of any other body in this file.
    NOTESAPP_UPLOAD_IDLE_TIMEOUT_MS: String(bodyIdleTimeoutMs),
  };
}

const config: ServerConfig = loadServerConfig(environment());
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
const archiveJobs = coordinatedArchiveJobs(
  diagnostics.coordination(coordination),
);
const server = await startTestServer({
  environment: environment(),
  handlers: (value) =>
    createHandlers(value, undefined, {
      store: identity,
      content,
      attachments: diagnostics.calls(attachments, exportCalls),
      archiveJobs,
    }),
  identity: adapter.resolver,
  protocols: [createAuthProtocol(config, auth.auth)],
  logStream: diagnostics.logStream,
});
configureClient(server.baseUrl, undefined);

const ownerEmail = 'export-owner@notes.invalid';
const ownerPassword = 'a-strong-export-password';
await bootstrapOwner({
  config,
  email: ownerEmail,
  name: 'ExportOwner',
  password: ownerPassword,
});
const cookie = await signInForSetup({
  email: ownerEmail,
  password: ownerPassword,
});

useDocumentHeaders(browser(cookie));
const account = await getAccount({ headers: browser(cookie) });
assert.match(account.data?.accountId ?? '', /^[0-9a-f-]{36}$/);
const listed = await listWorkspaces({ headers: browser(cookie) });
const workspaceId = listed.data?.workspaces[0]?.workspaceId ?? '';
assert.match(workspaceId, /^[0-9a-f-]{36}$/);

await test('workspace export reports a database failure after authorization', async (t) => {
  for (const statement of [
    'declare export_tasks',
    'move absolute 0 in export_tasks',
    'notesapp_reserve_archive_job',
  ]) {
    await t.test(statement, async (context) => {
      const query: unknown = Reflect.get(pg.Client.prototype, 'query');
      assert.ok(typeof query === 'function');
      let failed = false;
      let cleanupFailed = false;
      context.mock.method(
        pg.Client.prototype,
        'query',
        function (this: pg.Client, ...args: unknown[]) {
          const input = args[0];
          const sql =
            typeof input === 'string' ? input : readProperty(input, 'text');
          if (typeof sql === 'string' && sql.includes(statement)) {
            failed = true;
            throw Object.assign(new Error('Test connection stopped.'), {
              code: '57P01',
            });
          }
          if (failed && sql === 'close export_tasks') {
            cleanupFailed = true;
            throw new Error('Test cleanup failed.');
          }
          return Reflect.apply(query, this, args);
        },
      );
      const result = await exportWorkspace({
        headers: browser(cookie),
        path: { workspaceId },
      });
      assert.equal(failed, true);
      assert.equal(
        cleanupFailed,
        statement === 'move absolute 0 in export_tasks',
      );
      assert.equal(responseOf(result.response).status, 503);
      assert.equal(readProperty(result.error, 'code'), 'storage_unavailable');
    });
  }
});

await test('a workspace delete stops an export that is streaming and frees its reservation', async (t) => {
  const made = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Exported then deleted' },
  });
  assert.ok(made.data);
  const doomed = made.data.workspaceId;
  // Large notes in several read batches, so the answer waits on the client
  // before the server has read every note.
  const body = `# Big\n\n${'export bytes '.repeat(40_000)}\n`;
  for (let index = 0; index < 40; index += 1) {
    const note = await createFile({
      headers: browser(cookie),
      path: { workspaceId: doomed },
      body: {
        fileId: randomUUID(),
        revisionId: randomUUID(),
        mutationId: randomUUID(),
        deviceId: 'export-delete',
        path: `big/${String(index)}.md`,
        document: firstSave(body),
      },
    });
    assert.equal(note.error, undefined, JSON.stringify(note.error));
  }
  const released = Promise.withResolvers<void>();
  const release = coordination.releaseArchiveJob.bind(coordination);
  t.mock.method(coordination, 'releaseArchiveJob', async (id: string) => {
    await release(id);
    released.resolve();
  });

  const result = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId: doomed },
    parseAs: 'stream',
    signal: AbortSignal.timeout(20_000),
  });
  const response = responseOf(result.response);
  assert.equal(response.status, 200);
  const expectedBytes = Number(response.headers.get('content-length'));
  const reader = response.body?.getReader();
  assert.ok(reader);
  const first = await reader.read();
  assert.ok(first.value?.length);

  const deleted = await deleteWorkspace({
    headers: browser(cookie),
    path: { workspaceId: doomed },
  });
  assert.equal(responseOf(deleted.response).status, 200);

  let received = first.value.length;
  await assert.rejects(async () => {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return;
      received += chunk.value.length;
    }
  });
  assert.ok(received < expectedBytes);
  await released.promise;
});

await test('a database disconnect aborts a workspace export after it starts streaming', async (t) => {
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let reads = 0;
  let databaseSocket: Socket | undefined;
  let receivedArchiveBytes = false;
  const released = Promise.withResolvers<void>();
  const release = coordination.releaseArchiveJob.bind(coordination);
  t.mock.method(coordination, 'releaseArchiveJob', async (id: string) => {
    await release(id);
    released.resolve();
  });
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      if (args[0] === 'move absolute 0 in export_tasks' && ++reads === 2) {
        const socket = readProperty(readProperty(this, 'connection'), 'stream');
        assert.ok(socket instanceof Socket);
        databaseSocket = socket;
        const pending: unknown = Reflect.apply(query, this, [
          'select pg_sleep(10)',
          ...args.slice(1),
        ]);
        if (receivedArchiveBytes) socket.destroy();
        return pending;
      }
      return Reflect.apply(query, this, args);
    },
  );
  try {
    const result = await exportWorkspace({
      headers: browser(cookie),
      path: { workspaceId },
      parseAs: 'stream',
      signal: AbortSignal.timeout(5000),
    });
    const response = responseOf(result.response);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/zip');
    const expectedBytes = Number(response.headers.get('content-length'));
    const reader = response.body?.getReader();
    assert.ok(reader);
    const first = await reader.read();
    assert.ok(first.value?.length);
    const chunks = [first.value];
    receivedArchiveBytes = true;
    databaseSocket?.destroy();
    await assert.rejects(
      async () => {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) return;
          chunks.push(chunk.value);
        }
      },
      (error) =>
        error instanceof TypeError &&
        readProperty(error.cause, 'code') === 'UND_ERR_SOCKET',
    );
    const partial = Buffer.concat(chunks);
    assert.equal(reads, 2);
    assert.ok(partial.length < expectedBytes);
    assert.equal(partial.readUInt32LE(0), 0x0403_4b50);
    assert.throws(
      () => readArchive(partial),
      /the answer is not a zip archive/,
    );
    await released.promise;
  } finally {
    databaseSocket?.destroy();
  }
});

await test(
  'an export releases the slot if the client closes while it waits to reserve it',
  { timeout: 5_000 },
  async (t) => {
    const waiting = Promise.withResolvers<void>();
    const proceed = Promise.withResolvers<void>();
    const disconnected = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const close = new AbortController();
    t.after(() => {
      close.abort();
      proceed.resolve();
    });
    const emit: unknown = Reflect.get(ServerResponse.prototype, 'emit');
    assert.ok(typeof emit === 'function');
    t.mock.method(
      ServerResponse.prototype,
      'emit',
      function (this: ServerResponse, ...args: unknown[]) {
        if (args[0] === 'close' && this.req.url?.endsWith('/export'))
          disconnected.resolve();
        return Reflect.apply(emit, this, args);
      },
    );
    const reserve = coordination.reserveArchiveJob.bind(coordination);
    t.mock.method(
      coordination,
      'reserveArchiveJob',
      async (...args: Parameters<typeof reserve>) => {
        waiting.resolve();
        await proceed.promise;
        return reserve(...args);
      },
    );
    const release = coordination.releaseArchiveJob.bind(coordination);
    const releaseJob = t.mock.method(
      coordination,
      'releaseArchiveJob',
      async (id: string) => {
        await release(id);
        released.resolve();
      },
    );
    const first = exportWorkspace({
      headers: browser(cookie),
      path: { workspaceId },
      signal: close.signal,
    }).catch(() => undefined);
    await waiting.promise;
    close.abort();
    await disconnected.promise;
    proceed.resolve();
    await first;
    await released.promise;
    assert.equal(releaseJob.mock.callCount(), 1);
    t.mock.restoreAll();
    const next = await inspectWorkspaceExport({
      headers: browser(cookie),
      path: { workspaceId },
    });
    assert.equal(responseOf(next.response).status, 200);
  },
);

for (const phase of ['permission check', 'note planning'] as const)
  await test(
    `disconnecting during the ${phase} cancels the query before releasing the export slot`,
    { timeout: 8_000 },
    async (t) => {
      const admin = new pg.Pool({ connectionString: database.migrationUrl });
      const client = new AbortController();
      t.after(async () => {
        client.abort();
        await admin.end();
      });
      async function canLockWorkspace(): Promise<boolean> {
        const {
          rows: [row],
        } = await admin.query<{ acquired: boolean }>(
          'select pg_try_advisory_xact_lock(hashtext($1::text)::bigint) as acquired',
          [workspaceId],
        );
        return row?.acquired === true;
      }
      const released = Promise.withResolvers<boolean>();
      const release = coordination.releaseArchiveJob.bind(coordination);
      t.mock.method(coordination, 'releaseArchiveJob', async (id: string) => {
        const unlocked = await canLockWorkspace();
        await release(id);
        released.resolve(unlocked);
      });
      const reading = Promise.withResolvers<void>();
      const stopped = Promise.withResolvers<unknown>();
      const query: unknown = Reflect.get(pg.Client.prototype, 'query');
      assert.ok(typeof query === 'function');
      let blocked = false;
      t.mock.method(
        pg.Client.prototype,
        'query',
        function (this: pg.Client, ...args: unknown[]) {
          const sql = args[0];
          if (
            blocked ||
            typeof sql !== 'string' ||
            !(phase === 'note planning'
              ? sql.startsWith('SELECT f.id, f.path')
              : sql === 'select id from workspaces where id = $1')
          )
            return Reflect.apply(query, this, args);
          blocked = true;
          const callback = args.at(-1);
          assert.ok(typeof callback === 'function');
          // Hold a transaction lock while the read sleeps so the release order is observable.
          const pending: unknown = Reflect.apply(query, this, [
            `with held as materialized (select pg_advisory_xact_lock(hashtext($1::text)::bigint))
         select pg_sleep(30) from held`,
            [workspaceId],
            (error: unknown, result: unknown) => {
              stopped.resolve(error);
              return Reflect.apply(callback, undefined, [error, result]);
            },
          ]);
          reading.resolve();
          return pending;
        },
      );
      const first = exportWorkspace({
        headers: browser(cookie),
        path: { workspaceId },
        signal: client.signal,
      });
      await Promise.race([
        reading.promise,
        first.then(() => assert.fail(`The export ended before the ${phase}.`)),
      ]);
      await until(
        async () => !(await canLockWorkspace()),
        'the read holds the lock',
      );
      client.abort();
      assert.equal((await first).response, undefined);
      assert.equal(readProperty(await stopped.promise, 'code'), '57014');
      assert.equal(await released.promise, true);
      const next = await inspectWorkspaceExport({
        headers: browser(cookie),
        path: { workspaceId },
      });
      assert.equal(responseOf(next.response).status, 200);
    },
  );

await test(
  'disconnecting during cursor declaration cancels the lock wait before releasing the slot',
  { timeout: 8_000 },
  async (t) => {
    const admin = new pg.Pool({ connectionString: database.migrationUrl });
    const observer = new pg.Pool({ connectionString: database.runtimeUrl });
    const blocking = await admin.connect();
    const controller = new AbortController();
    const released = Promise.withResolvers<boolean>();
    const active = async () => {
      const result = await observer.query(
        "select 1 from pg_stat_activity where datname = current_database() and state = 'active' and wait_event_type = 'Lock' and query like 'declare export_tasks%'",
      );
      return result.rowCount === 1;
    };
    const release = coordination.releaseArchiveJob.bind(coordination);
    t.mock.method(coordination, 'releaseArchiveJob', async (id: string) => {
      const stopped = !(await active());
      await release(id);
      released.resolve(stopped);
    });
    try {
      await blocking.query('begin');
      await blocking.query('lock table public.tasks in access exclusive mode');
      const first = exportWorkspace({
        headers: browser(cookie),
        path: { workspaceId },
        signal: controller.signal,
      });
      await until(active, 'the cursor declaration is waiting for a table lock');
      controller.abort();
      assert.equal((await first).response, undefined);
      assert.equal(await released.promise, true);
    } finally {
      controller.abort();
      await blocking.query('rollback');
      blocking.release();
      await Promise.all([admin.end(), observer.end()]);
    }
  },
);

for (const lost of [false, true])
  await test(
    lost
      ? 'an export keeps its slot after the note socket and cancel request fail'
      : 'disconnecting during a streamed note read waits for database cancellation before releasing the slot',
    { timeout: 8_000 },
    async (t) => {
      const note = await createFile({
        headers: browser(cookie),
        path: { workspaceId },
        body: {
          fileId: randomUUID(),
          path: `streamed-note-cancel-${String(lost)}.md`,
          revisionId: randomUUID(),
          mutationId: randomUUID(),
          deviceId: 'export-test',
          document: firstSave('# Note\n'),
        },
      });
      assert.equal(responseOf(note.response).status, 201);
      const admin = new pg.Pool({ connectionString: database.runtimeUrl });
      const query: unknown = Reflect.get(pg.Client.prototype, 'query');
      assert.ok(typeof query === 'function');
      const paused = 'select pg_sleep(10) /* export note read */';
      let databaseSocket: Socket | undefined;
      const cancelled = Promise.withResolvers<void>();
      const active = async () =>
        (
          await admin.query(
            "select 1 from pg_stat_activity where datname = current_database() and state = 'active' and query = $1",
            [paused],
          )
        ).rowCount === 1;
      t.mock.method(
        pg.Client.prototype,
        'query',
        function (this: pg.Client, ...args: unknown[]) {
          const sql = args[0];
          if (
            typeof sql === 'string' &&
            sql.startsWith('SELECT r.id, c.markdown')
          ) {
            const socket = readProperty(
              readProperty(this, 'connection'),
              'stream',
            );
            assert.ok(socket instanceof Socket);
            databaseSocket = socket;
            const callback = args.at(-1);
            return Reflect.apply(
              query,
              this,
              typeof callback === 'function' ? [paused, callback] : [paused],
            );
          }
          if (
            lost &&
            typeof sql === 'string' &&
            sql.startsWith('select pg_cancel_backend(pid)')
          ) {
            cancelled.resolve();
            return Reflect.apply(query, this, [
              sql.replace('pg_cancel_backend(pid)', 'false'),
              ...args.slice(1),
            ]);
          }
          return Reflect.apply(query, this, args);
        },
      );
      const released = Promise.withResolvers<boolean>();
      const release = coordination.releaseArchiveJob.bind(coordination);
      t.mock.method(coordination, 'releaseArchiveJob', async (id: string) => {
        const stopped = !(await active());
        await release(id);
        released.resolve(stopped);
      });
      const controller = new AbortController();
      try {
        const response = await exportWorkspace({
          headers: browser(cookie),
          path: { workspaceId },
          parseAs: 'stream',
          signal: controller.signal,
        });
        assert.equal(responseOf(response.response).status, 200);
        await until(active, 'the streamed note query is active');
        controller.abort();
        if (lost) {
          await cancelled.promise;
          databaseSocket?.destroy();
        }
        assert.equal(await released.promise, true);
      } finally {
        controller.abort();
        if (lost) databaseSocket?.destroy();
        await admin.end();
      }
    },
  );

for (const confirmed of [true, false])
  await test(
    confirmed
      ? 'disconnecting during task planning cancels the database read and releases the export slot'
      : 'an unconfirmed task cancellation keeps its archive reservation until recovery',
    { timeout: 8_000 },
    async (t) => {
      const reading = Promise.withResolvers<void>();
      const stopped = Promise.withResolvers<unknown>();
      const observer = new pg.Pool({ connectionString: database.runtimeUrl });
      t.after(() => observer.end());
      const released = Promise.withResolvers<boolean>();
      const retained = Promise.withResolvers<void>();
      const renewalAttempted = Promise.withResolvers<void>();
      t.mock.method(coordination, 'renewArchiveJob', () => {
        renewalAttempted.resolve();
        return Promise.reject(
          new Error('The database cannot renew the lease.'),
        );
      });
      const reserve = archiveJobs.reserve.bind(archiveJobs);
      let reservationId: string | undefined;
      t.mock.method(
        archiveJobs,
        'reserve',
        async (...args: Parameters<typeof reserve>) => {
          const lease = await reserve(...args);
          reservationId = lease.id;
          return {
            ...lease,
            release: async (unconfirmed?: ArchiveBackendUnconfirmedError) => {
              try {
                await lease.release(unconfirmed);
              } finally {
                if (unconfirmed) retained.resolve();
              }
            },
          };
        },
      );
      const release = coordination.releaseArchiveJob.bind(coordination);
      let readStopped = false;
      const releaseJob = t.mock.method(
        coordination,
        'releaseArchiveJob',
        async (id: string) => {
          const stoppedBeforeRelease = readStopped;
          await release(id);
          released.resolve(stoppedBeforeRelease);
        },
      );
      const query: unknown = Reflect.get(pg.Client.prototype, 'query');
      assert.ok(typeof query === 'function');
      let blocked = false;
      let recoveryBlocked = !confirmed;
      t.mock.method(
        pg.Client.prototype,
        'query',
        function (this: pg.Client, ...args: unknown[]) {
          const sql = args[0];
          if (
            recoveryBlocked &&
            typeof sql === 'string' &&
            (sql.includes('pg_cancel_backend(pid)') ||
              sql.includes('pg_terminate_backend(pid, 500)'))
          ) {
            return Reflect.apply(query, this, ['select 1/0', args.at(-1)]);
          }
          if (blocked || args[0] !== 'fetch forward 64 from export_tasks')
            return Reflect.apply(query, this, args);
          blocked = true;
          const callback = args.at(-1);
          assert.ok(typeof callback === 'function');
          const pending: unknown = Reflect.apply(query, this, [
            'select pg_sleep(30)',
            (error: unknown, result: unknown) => {
              readStopped = true;
              stopped.resolve(error);
              return Reflect.apply(callback, undefined, [error, result]);
            },
          ]);
          reading.resolve();
          return pending;
        },
      );
      const client = new AbortController();
      t.after(() => client.abort());
      const first = exportWorkspace({
        headers: browser(cookie),
        path: { workspaceId },
        signal: client.signal,
      });
      await Promise.race([
        reading.promise,
        first.then(() => assert.fail('The export ended before the task read.')),
      ]);
      await until(async () => {
        const activity = await observer.query(
          `select 1 from pg_stat_activity where datname = current_database()
         and state = 'active' and query = 'select pg_sleep(30)'`,
        );
        return activity.rowCount === 1;
      }, 'the task read is active');
      if (!confirmed) {
        const admin = new pg.Pool({ connectionString: database.migrationUrl });
        try {
          const reservation = await admin.query<{ protected: boolean }>(
            "select expires_at > clock_timestamp() + interval '60 seconds' as protected from archive_jobs where id = $1",
            [reservationId],
          );
          assert.equal(reservation.rows[0]?.protected, true);
        } finally {
          await admin.end();
        }
      }
      client.abort();
      assert.equal((await first).response, undefined);
      if (!confirmed) {
        await retained.promise;
        try {
          assert.equal(releaseJob.mock.callCount(), 0);
          await renewalAttempted.promise;
          const refused = await inspectWorkspaceExport({
            headers: browser(cookie),
            path: { workspaceId },
          });
          assert.equal(responseOf(refused.response).status, 429);
        } finally {
          recoveryBlocked = false;
          await released.promise;
        }
        const next = await inspectWorkspaceExport({
          headers: browser(cookie),
          path: { workspaceId },
        });
        assert.equal(responseOf(next.response).status, 200);
        return;
      }
      assert.equal(await released.promise, true);
      assert.equal(readProperty(await stopped.promise, 'code'), '57014');
      const next = await inspectWorkspaceExport({
        headers: browser(cookie),
        path: { workspaceId },
      });
      assert.equal(responseOf(next.response).status, 200);
    },
  );

await test(
  'an archive reader keeps its slot across a recovery restart during a partition',
  { timeout: 12_000 },
  async (t) => {
    const backend = new pg.Client({ connectionString: database.runtimeUrl });
    backend.on('error', () => undefined);
    await backend.connect();
    const admin = await openSession(database.migrationUrl);
    const observer = await openSession(database.runtimeUrl);
    t.after(() => observer.close());
    const accountId = account.data?.accountId;
    assert.ok(accountId);
    const id = randomUUID();
    const reserved = await coordination.reserveArchiveJob(
      id,
      accountId,
      60_000,
      { account: 1, installation: 2 },
      0,
    );
    assert.equal(reserved.state, 'reserved');
    const {
      rows: [registered],
    } = await backend.query<{ pid: number }>('select pg_backend_pid() as pid');
    assert.ok(registered);
    t.after(async () => {
      try {
        await admin.query(
          'select pg_terminate_backend(pid, 500) from pg_stat_activity where pid = $1',
          [registered.pid],
        );
      } finally {
        await backend.end();
        await admin.close();
        await coordination.releaseArchiveJob(id);
      }
    });
    assert.deepEqual(
      (
        await backend.query(
          'select notesapp_hold_task_archive_job($1, $2) as held',
          [id, accountId],
        )
      ).rows,
      [{ held: true }],
    );
    const paused = 'select pg_sleep(30) /* abandoned archive read */';
    const read = backend.query(paused).catch(() => undefined);
    await until(
      async () =>
        (
          await observer.query(
            'select pid from pg_stat_activity where pid = $1 and query = $2 and state = $3',
            [registered.pid, paused, 'active'],
          )
        ).length === 1,
      'the abandoned archive read is active',
    );
    await admin.query(
      "update archive_jobs set expires_at = clock_timestamp() - interval '1 second' where id = $1",
      [id],
    );
    assert.deepEqual(
      await observer.query(
        `select reader.id, reader.pid from public.notesapp_expired_archive_readers() reader
         join pg_stat_activity activity on activity.pid = reader.pid
         where reader.id = $1 and activity.backend_start is not null`,
        [id],
      ),
      [{ id, pid: registered.pid }],
    );
    const inspect = () =>
      inspectWorkspaceExport({
        headers: browser(cookie),
        path: { workspaceId },
      });
    const query: unknown = Reflect.get(pg.Client.prototype, 'query');
    assert.ok(typeof query === 'function');
    const oldControlFailed = Promise.withResolvers<void>();
    const newControlFailed = Promise.withResolvers<void>();
    let partitioned = true;
    let controlFailures = 0;
    t.mock.method(
      pg.Client.prototype,
      'query',
      function (this: pg.Client, ...args: unknown[]) {
        const [sql] = args;
        if (
          partitioned &&
          typeof sql === 'string' &&
          sql.startsWith(
            'select reader.id, reader.pid, activity.backend_start::text',
          )
        ) {
          const callback = args.at(-1);
          assert.ok(typeof callback === 'function');
          queueMicrotask(() => {
            Reflect.apply(callback, undefined, [
              new Error('The archive control connection is unavailable.'),
            ]);
            if (++controlFailures === 1) oldControlFailed.resolve();
            else newControlFailed.resolve();
          });
          return undefined;
        }
        return Reflect.apply(query, this, args);
      },
    );
    const old = openAttachmentStore(database.runtimeUrl, attachments.objects, {
      reclaimExpiredArchiveReads: true,
    });
    try {
      await oldControlFailed.promise;
    } finally {
      await old.close();
    }
    assert.equal(responseOf((await inspect()).response).status, 429);
    const replacement = openAttachmentStore(
      database.runtimeUrl,
      attachments.objects,
      { reclaimExpiredArchiveReads: true },
    );
    t.after(() => replacement.close());
    await newControlFailed.promise;
    assert.equal(responseOf((await inspect()).response).status, 429);
    assert.deepEqual(
      await observer.query(
        'select pid from pg_stat_activity where pid = $1 and state = $2',
        [registered.pid, 'active'],
      ),
      [{ pid: registered.pid }],
    );
    partitioned = false;
    await until(
      async () =>
        (await admin.query('select id from archive_jobs where id = $1', [id]))
          .length === 0,
      'the replacement releases the abandoned slot',
    );
    await read;
    assert.deepEqual(
      await admin.query('select pid from pg_stat_activity where pid = $1', [
        registered.pid,
      ]),
      [],
    );
    assert.equal(responseOf((await inspect()).response).status, 200);
  },
);

await test(
  'an in-flight renewal preserves the recovery time after an unconfirmed cancellation',
  { timeout: 5_000 },
  async (t) => {
    const allowed = Promise.withResolvers<void>();
    const started = Promise.withResolvers<number>();
    const renew = coordination.renewArchiveJob.bind(coordination);
    const renewal = t.mock.method(
      coordination,
      'renewArchiveJob',
      async (id: string, ttl: number) => {
        started.resolve(ttl);
        await allowed.promise;
        return renew(id, ttl);
      },
    );
    const accountId = account.data?.accountId;
    assert.ok(accountId);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const lease = await archiveJobs.reserve(
      accountId,
      0,
      taskArchiveRecoveryMs,
    );
    try {
      t.mock.timers.tick(20_000);
      assert.equal(await started.promise, 60_000 + taskArchiveRecoveryMs);
      await lease.release(new ArchiveBackendUnconfirmedError());
      allowed.resolve();
      assert.equal(await renewal.mock.calls[0]?.result, true);
      assert.equal(renewal.mock.callCount(), 1);
    } finally {
      allowed.resolve();
      t.mock.timers.reset();
      await renewal.mock.calls[0]?.result;
      await coordination.releaseArchiveJob(lease.id);
    }
  },
);

await test(
  'an export retries a failed renewal and cuts off the download when it loses the lease',
  { timeout: 5_000 },
  async (t) => {
    const reading = Promise.withResolvers<void>();
    const finishRead = Promise.withResolvers<void>();
    const closed = Promise.withResolvers<void>();
    const released = Promise.withResolvers<void>();
    const release = coordination.releaseArchiveJob.bind(coordination);
    t.mock.method(coordination, 'releaseArchiveJob', async (id: string) => {
      await release(id);
      released.resolve();
    });
    let reads = 0;
    t.mock.method(attachments, 'taskArchive', () =>
      Promise.resolve({
        async *read() {
          if (++reads === 2) {
            reading.resolve();
            await finishRead.promise;
          }
          yield Buffer.from('{"tasks":[],"completions":[]}\n');
        },
        close() {
          closed.resolve();
          return Promise.resolve();
        },
      }),
    );
    let renewals = 0;
    t.mock.method(coordination, 'renewArchiveJob', () => {
      if (++renewals === 1)
        return Promise.reject(new Error('Database unavailable.'));
      return Promise.resolve(false);
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const result = await exportWorkspace({
        headers: browser(cookie),
        path: { workspaceId },
        parseAs: 'stream',
        signal: AbortSignal.timeout(4_000),
      });
      const response = responseOf(result.response);
      assert.equal(response.status, 200);
      const reader = response.body?.getReader();
      assert.ok(reader);
      assert.ok((await reader.read()).value?.length);
      await reading.promise;
      t.mock.timers.tick(20_000);
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.equal(renewals, 1);
      t.mock.timers.tick(1_000);
      await assert.rejects(
        async () => {
          while (!(await reader.read()).done) continue;
        },
        { name: 'TypeError' },
      );
      assert.equal(renewals, 2);
      await closed.promise;
      await released.promise;
    } finally {
      finishRead.resolve();
      t.mock.timers.reset();
    }
  },
);

await test(
  'an export keeps its lease while the HTTP response blocks more bytes',
  { timeout: 5_000 },
  async (t) => {
    t.mock.method(attachments, 'taskArchive', () =>
      Promise.resolve({
        async *read() {
          const chunk = Buffer.alloc(1024, 32);
          for (let index = 0; index < 256; index += 1) yield chunk;
        },
        close: () => Promise.resolve(),
      }),
    );
    const pending = Promise.withResolvers<ServerResponse>();
    const held: { response?: ServerResponse } = {};
    t.after(() => {
      held.response?.destroy();
    });
    const write: unknown = Reflect.get(ServerResponse.prototype, 'write');
    assert.ok(typeof write === 'function');
    t.mock.method(
      ServerResponse.prototype,
      'write',
      function (this: ServerResponse, ...args: unknown[]) {
        const written: unknown = Reflect.apply(write, this, args);
        if (this.getHeader('content-type') === 'application/zip') {
          held.response = this;
          pending.resolve(this);
          return false;
        }
        return written;
      },
    );
    const renew = t.mock.method(coordination, 'renewArchiveJob', () =>
      Promise.resolve(false),
    );
    const released = Promise.withResolvers<void>();
    const release = coordination.releaseArchiveJob.bind(coordination);
    t.mock.method(coordination, 'releaseArchiveJob', async (id: string) => {
      await release(id);
      released.resolve();
    });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const request = get(
      exportWorkspaceAddress({ workspaceId }),
      {
        headers: browser(cookie),
        agent: false,
        signal: AbortSignal.timeout(4_000),
      },
      (response) => response.resume(),
    );
    request.once('error', pending.reject);
    try {
      const raw = await pending.promise;
      assert.equal(raw.statusCode, 200);
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.equal(raw.destroyed, false);
      t.mock.timers.tick(20_000);
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.equal(renew.mock.callCount(), 1);
      assert.equal(raw.destroyed, true);
      await released.promise;
    } finally {
      held.response?.destroy();
      request.destroy();
      t.mock.timers.reset();
    }
  },
);

await test('an export returns a retryable response when its reservation arrives expired', async (t) => {
  const openArchive = t.mock.method(attachments, 'taskArchive');
  const reserve = archiveJobs.reserve.bind(archiveJobs);
  t.mock.method(
    archiveJobs,
    'reserve',
    async (...args: Parameters<typeof reserve>) => {
      const lease = await reserve(...args);
      assert.throws(lease.lost, { name: 'ArchiveJobLeaseLostError' });
      return lease;
    },
  );
  const release = t.mock.method(coordination, 'releaseArchiveJob');
  const result = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId },
  });
  assert.equal(responseOf(result.response).status, 503);
  assert.equal(readProperty(result.error, 'code'), 'storage_unavailable');
  assert.equal(release.mock.callCount(), 1);
  assert.equal(openArchive.mock.callCount(), 0);
});

await test('an export cursor can take more than ten seconds to materialize', async (t) => {
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let delayed = false;
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = args[0];
      if (typeof sql === 'string' && sql.startsWith('declare export_tasks')) {
        delayed = true;
        return Reflect.apply(query, this, [
          `declare export_tasks scroll cursor with hold for
           select 1 as section, '{}'::text as value from pg_sleep(10.2)
           where $1::uuid is not null`,
          ...args.slice(1),
        ]);
      }
      return Reflect.apply(query, this, args);
    },
  );
  const result = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId },
    signal: AbortSignal.timeout(20_000),
  });
  assert.equal(delayed, true);
  assert.equal(
    responseOf(result.response).status,
    200,
    JSON.stringify(result.error),
  );
  assert.ok(result.data);
});

await test('PostgreSQL stops an export that exceeds the held cursor budget', async (t) => {
  const observer = await openSession(database.migrationUrl);
  t.after(() => observer.close());
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let backendPid: unknown;
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = args[0];
      if (typeof sql === 'string' && sql.startsWith('declare export_tasks')) {
        backendPid = Reflect.get(this, 'processID');
        return Reflect.apply(query, this, [
          `declare export_tasks scroll cursor with hold for
           select 1 as section, '{}'::text as value from pg_sleep(2)
           where $1::uuid is not null`,
          ...args.slice(1),
        ]);
      }
      if (
        typeof sql === 'string' &&
        sql.includes("set_config('transaction_timeout'")
      )
        return Reflect.apply(query, this, [sql, ['250ms'], ...args.slice(2)]);
      return Reflect.apply(query, this, args);
    },
  );
  const result = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId },
    signal: AbortSignal.timeout(8000),
  });
  const response = responseOf(result.response);
  assert.equal(response.status, 503, JSON.stringify(result.error ?? null));
  assert.match(JSON.stringify(result.error), /storage_unavailable/);
  assert.ok(response.headers.has('retry-after'));
  assert.equal(typeof backendPid, 'number');
  assert.deepEqual(
    await observer.query('select pid from pg_stat_activity where pid = $1', [
      backendPid,
    ]),
    [],
  );
});

await test('a held workspace export lock returns a retryable storage response', async (t) => {
  const holder = await openSession(database.runtimeUrl);
  t.after(() => holder.close());
  await holder.query('begin');
  await holder.query(
    "select pg_advisory_xact_lock(hashtextextended('notesapp:export:' || $1::uuid::text, 0))",
    [workspaceId],
  );
  const result = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId },
    signal: AbortSignal.timeout(5000),
  });
  const response = responseOf(result.response);
  assert.equal(response.status, 503);
  assert.equal(readProperty(result.error, 'code'), 'storage_unavailable');
  assert.ok(response.headers.has('retry-after'));
});

/** The identifiers that every write of this test carries. */
function ids(): { revisionId: string; mutationId: string; deviceId: string } {
  return {
    revisionId: randomUUID(),
    mutationId: randomUUID(),
    deviceId: 'integration-device',
  };
}

/** Creates one note and returns its identifiers and its entity tag. */
async function newNote(
  path: string,
  text: string,
): Promise<{ fileId: string; tag: string; revisionId: string }> {
  const fileId = randomUUID();
  const created = await createFile({
    headers: browser(cookie),
    path: { workspaceId },
    body: { fileId, path, document: firstSave(text), ...ids() },
  });
  assert.equal(created.error, undefined, JSON.stringify(created.error));
  const tag = responseOf(created.response).headers.get('etag') ?? '';
  assert.notEqual(tag, '');
  return { fileId, tag, revisionId: created.data?.revision.revisionId ?? '' };
}

const pngBytes = await sharp({
  create: {
    width: 24,
    height: 24,
    channels: 4,
    background: { r: 12, g: 240, b: 90, alpha: 1 },
  },
})
  .png()
  .toBuffer();

await test('one note is exported as a Markdown file with its name', async () => {
  const text = '# Quarter plan\n\nThe body of the note.\n';
  const note = await newNote('plans/quarter plan.md', text);
  const answer = await exportNote({
    headers: browser(cookie),
    path: { workspaceId, fileId: note.fileId },
  });
  assert.equal(answer.error, undefined, JSON.stringify(answer.error));
  const response = responseOf(answer.response);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/markdown');
  assert.equal(
    response.headers.get('content-disposition'),
    `attachment; filename="quarter plan.md"; filename*=UTF-8''quarter%20plan.md`,
  );
  // The generated client parses a text media type into a string.
  assert.equal(answer.data, text);
});

await test('a hostile note name reaches the header encoded', async () => {
  // The export path and the attachment path share one encoder. A quote and a
  // semicolon cannot end the field or start a second one, and an apostrophe and
  // a bracket are encoded, because neither is a character that RFC 8187 carries
  // unencoded in an extended value.
  const name = `report "final";it${String.fromCharCode(39)}s (v2).md`;
  const note = await newNote(`plans/${name}`, '# Report\n');
  const answer = await exportNote({
    headers: browser(cookie),
    path: { workspaceId, fileId: note.fileId },
  });
  const response = responseOf(answer.response);
  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get('content-disposition'),
    `attachment; filename="report _final_;it${String.fromCharCode(39)}s (v2).md"; filename*=UTF-8''report%20%22final%22%3Bit%27s%20%28v2%29.md`,
  );
});

await test('a deleted note cannot be exported', async () => {
  const note = await newNote('plans/gone.md', '# Gone\n');
  const removed = await deleteFile({
    headers: { ...browser(cookie), 'if-match': note.tag },
    path: { workspaceId, fileId: note.fileId },
    body: {
      ...ids(),
      document: await deletionForHead(workspaceId, note.tag.replace(/"/g, '')),
    },
  });
  assert.equal(removed.error, undefined, JSON.stringify(removed.error));
  const answer = await exportNote({
    headers: browser(cookie),
    path: { workspaceId, fileId: note.fileId },
  });
  assert.equal(responseOf(answer.response).status, 404);
});

await test('the archive holds every live note and the images they use', async () => {
  // One image, referenced by one note.
  const uploaded = await uploadAttachment({
    headers: browser(cookie),
    path: { workspaceId },
    body: { file: new File([pngBytes], 'shot.png', { type: 'image/png' }) },
  });
  assert.ok(uploaded.data);
  const attachmentRevisionId = randomUUID();
  const finalized = await finalizeAttachment({
    headers: browser(cookie),
    path: { workspaceId, objectId: uploaded.data.objectId },
    body: {
      fileId: randomUUID(),
      revisionId: attachmentRevisionId,
      path: 'attachments/shot.png',
      digest: uploaded.data.digest,
      mutationId: randomUUID(),
      deviceId: 'integration-device',
    },
  });
  assert.equal(responseOf(finalized.response).status, 200);

  const illustrated = '# With an image\n\n![shot](../attachments/shot.png)\n';
  await newNote('folder/illustrated.md', illustrated);
  const plain = '# Plain note\n\nNothing special.\n';
  await newNote('plain.md', plain);
  // The archive must keep order and bytes across more than one read batch.
  const batchNotes = new Map<string, string>();
  for (let index = 0; index < 17; index += 1) {
    const path = `batch/note-${String(index).padStart(2, '0')}.md`;
    const text = `# Note ${String(index)}\n`;
    await newNote(path, text);
    batchNotes.set(path, text);
  }

  // One note that is deleted must not be in the archive.
  const doomed = await newNote('folder/doomed.md', '# Doomed\n');
  const removed = await deleteFile({
    headers: { ...browser(cookie), 'if-match': doomed.tag },
    path: { workspaceId, fileId: doomed.fileId },
    body: {
      ...ids(),
      document: await deletionForHead(
        workspaceId,
        doomed.tag.replace(/"/g, ''),
      ),
    },
  });
  assert.equal(removed.error, undefined, JSON.stringify(removed.error));

  const answer = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId },
  });
  assert.equal(answer.error, undefined, JSON.stringify(answer.error));
  const response = responseOf(answer.response);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/zip');
  assert.match(
    response.headers.get('content-disposition') ?? '',
    /^attachment; filename="notes\.zip"/,
  );

  const archive = await archiveBytes(answer.data);
  const entries = readArchive(archive);
  const paths = [...entries.keys()];
  assert.ok(paths.includes('folder/illustrated.md'), paths.join(', '));
  assert.ok(paths.includes('plain.md'), paths.join(', '));
  assert.equal(
    entries.get('folder/illustrated.md')?.toString('utf8'),
    illustrated,
  );
  assert.equal(entries.get('plain.md')?.toString('utf8'), plain);
  assert.deepEqual(
    paths.filter((path) => path.startsWith('batch/')),
    [...batchNotes.keys()],
  );
  for (const [path, text] of batchNotes)
    assert.equal(entries.get(path)?.toString('utf8'), text);
  // A deleted note holds no place in the file tree, so it is not exported.
  assert.equal(paths.includes('folder/doomed.md'), false);
  assert.equal(paths.includes('plans/gone.md'), false);
  // The referenced image travels with its exact bytes.
  const image = entries.get('attachments/shot.png');
  assert.ok(image !== undefined, paths.join(', '));
  assert.equal(Buffer.compare(image, pngBytes), 0);

  const createdWorkspace = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Imported workspace' },
  });
  const importedWorkspaceId = createdWorkspace.data?.workspaceId ?? '';
  assert.match(importedWorkspaceId, /^[0-9a-f-]{36}$/);
  const imported = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: importedWorkspaceId },
    body: {
      file: new File([archive], 'notes.zip', { type: 'application/zip' }),
    },
  });
  assert.deepEqual(imported.data, {
    notes: paths.filter((path) => path.endsWith('.md')).length,
    attachments: 1,
    skipped: { files: 0, kinds: [] },
  });
  const roundTrip = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId: importedWorkspaceId },
  });
  const roundTripEntries = readArchive(await archiveBytes(roundTrip.data));
  assert.deepEqual([...roundTripEntries.keys()], [...entries.keys()]);
  for (const [path, bytes] of entries)
    assert.equal(
      Buffer.compare(roundTripEntries.get(path) ?? Buffer.alloc(0), bytes),
      0,
    );
});

await test('the archive follows a rename and a later edit', async () => {
  const first = await newNote('moving.md', '# One\n');
  const changed = await updateFile({
    headers: { ...browser(cookie), 'if-match': first.tag },
    path: { workspaceId, fileId: first.fileId },
    body: {
      document: await saveForHead(workspaceId, first.revisionId, '# Two\n'),
      path: 'moved/renamed.md',
      ...ids(),
    },
  });
  assert.equal(changed.error, undefined, JSON.stringify(changed.error));
  const answer = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId },
  });
  const entries = readArchive(await archiveBytes(answer.data));
  assert.equal(entries.get('moved/renamed.md')?.toString('utf8'), '# Two\n');
  assert.equal(entries.has('moving.md'), false);
});

await test('a task backup includes Trash, reminder rules and old completions from one frozen read', async (t) => {
  const space = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Task backup' },
  });
  const target = space.data?.workspaceId;
  assert.ok(target);
  const accountId = account.data?.accountId;
  assert.ok(accountId);
  const session = await openSession(database.migrationUrl);
  t.after(() => session.close());
  const taskId = randomUUID(),
    occurrence = randomUUID(),
    completion = randomUUID();
  await session.query(
    `insert into tasks(workspace_id,id,title,description,occurrence_id,position,created_by,revision,field_revisions,trashed_at,trash_token)
    values ($1,$2,'Read the guide','Offline notes',$3,'1',$4,1,'{"title":1}',now(),gen_random_uuid())`,
    [target, taskId, occurrence, accountId],
  );
  await session.query(
    "insert into task_reminders(workspace_id,task_id,id,kind,minutes) values($1,$2,gen_random_uuid(),'relative',30)",
    [target, taskId],
  );
  await session.query(
    "insert into task_completions(workspace_id,task_id,id,occurrence_id,completed_at,completed_by) values($1,$2,$3,$4,now()-interval '1 year',$5)",
    [target, taskId, completion, occurrence, accountId],
  );
  const planned = await inspectWorkspaceExport({
    headers: browser(cookie),
    path: { workspaceId: target },
  });
  const result = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId: target },
  });
  assert.equal(result.response?.status, 200);
  const bytes = await archiveBytes(result.data);
  assert.equal(
    Number(planned.response?.headers.get('content-length')),
    bytes.length,
  );
  const archive = readArchive(bytes);
  const manifest = archive.get('.tidynotebook/manifest.json');
  const tasks = archive.get('.tidynotebook/tasks.json');
  assert.ok(manifest && tasks);
  assert.deepEqual(JSON.parse(manifest.toString()), {
    format: 'tidynotebook-workspace',
    version: 1,
    entries: metadataPaths,
  });
  const data: unknown = JSON.parse(tasks.toString());
  const records: unknown = readProperty(data, 'tasks');
  assert.ok(Array.isArray(records));
  assert.equal(records.length, 1);
  const item: unknown = records[0];
  assert.equal(readProperty(item, 'id'), taskId);
  assert.equal(readProperty(item, 'title'), 'Read the guide');
  assert.ok(readProperty(item, 'trashedAt'));
  assert.deepEqual(readProperty(item, 'fieldRevisions'), { title: 1 });
  const reminders: unknown = readProperty(item, 'reminders');
  assert.ok(Array.isArray(reminders));
  assert.equal(readProperty(reminders[0], 'minutes'), 30);
  const history: unknown = readProperty(data, 'completions');
  assert.ok(Array.isArray(history));
  assert.equal(readProperty(history[0], 'id'), completion);
  assert.ok(data && typeof data === 'object');
  assert.deepEqual(Object.keys(data), ['tasks', 'completions']);
  const frozen = await attachments.taskArchive(
    memberActor(accountId, target),
    target,
  );
  try {
    await session.query('delete from tasks where workspace_id=$1 and id=$2', [
      target,
      taskId,
    ]);
    const parts: Buffer[] = [];
    for await (const chunk of frozen.read()) parts.push(chunk);
    assert.deepEqual(Buffer.concat(parts), tasks);
  } finally {
    await frozen.close();
  }
  const hidden = await attachments.taskArchive(
    memberActor(accountId, target),
    target,
  );
  try {
    await session.query('select public.notesapp_queue_workspace_erasure($1)', [
      target,
    ]);
    await assert.rejects(async () => {
      for await (const _chunk of hidden.read()) continue;
    }, WorkspaceUnavailableError);
  } finally {
    await hidden.close().catch(() => undefined);
  }
});

await test('a stranger cannot export a workspace', async () => {
  const otherWorkspace = randomUUID();
  await seedWorkspace(database, otherWorkspace, [
    { accountId: randomUUID(), role: 'owner' },
  ]);
  const answer = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId: otherWorkspace },
  });
  assert.equal(responseOf(answer.response).status, 404);
});

/** Starts an import of the owner, and answers its identifier. */
async function startedImport(targetId: string, size: number): Promise<string> {
  const started = await startWorkspaceImport({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: { size },
  });
  assert.equal(started.error, undefined, JSON.stringify(started.error));
  return started.data?.importId ?? '';
}

await test('a part that streams while its workspace is deleted stops', async () => {
  const space = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Deleted during an import' },
  });
  const doomed = space.data?.workspaceId;
  assert.ok(doomed);
  const importId = await startedImport(doomed, 1000);
  const body = new PassThrough();
  // The body keeps arriving, so only the access check can stop it.
  const trickle = setInterval(() => body.write('P'), bodyIdleTimeoutMs / 3);
  const answer = server.app.inject({
    method: 'PUT',
    url: `/api/workspaces/${doomed}/imports/${importId}/parts/1`,
    headers: {
      ...browser(cookie),
      'content-type': 'application/octet-stream',
      'content-length': '1000',
    },
    payload: body,
  });
  try {
    await delay(bodyIdleTimeoutMs);
    const deleted = await deleteWorkspace({
      headers: browser(cookie),
      path: { workspaceId: doomed },
    });
    assert.equal(responseOf(deleted.response).status, 200);
    const stopped = await answer;
    assert.equal(stopped.statusCode, 404, stopped.body);
  } finally {
    clearInterval(trickle);
    body.destroy();
  }
});

await test('a part that stops arriving answers with the declared timeout', async () => {
  // The defect this covers: the import route read its body with no idle
  // bound. A sender that stopped in the middle therefore held its slot until
  // the total receive bound fired. Each part of an import keeps that bound
  // (record 0192).
  //
  // The generated operation cannot express a body that arrives in pieces, so
  // this drives the real instance through `app.inject`, which is the one
  // permitted way to send such a request.
  const importId = await startedImport(workspaceId, 1000);
  const body = new PassThrough();
  body.write('PK');

  const started = Date.now();
  const answer = await server.app.inject({
    method: 'PUT',
    url: `/api/workspaces/${workspaceId}/imports/${importId}/parts/1`,
    headers: {
      ...browser(cookie),
      'content-type': 'application/octet-stream',
      'content-length': '1000',
    },
    payload: body,
  });
  body.destroy();

  assert.equal(answer.statusCode, 408);
  assert.equal(
    answer.headers['content-type'],
    'application/problem+json; charset=utf-8',
  );
  const problem: unknown = JSON.parse(answer.body);
  assert.equal(readProperty(problem, 'code'), 'request_timeout');
  assert.equal(
    readProperty(problem, 'detail'),
    'The import stopped. Send the zip file again.',
  );
  // The answer waits for the bound and not for the request bound of the whole
  // deployment, which is forty times longer.
  assert.ok(
    Date.now() - started >= bodyIdleTimeoutMs,
    'the answer came before the idle bound',
  );
  assert.ok(
    Date.now() - started < 30_000,
    'the answer waited for the request bound',
  );
  // The store keeps no byte of the part that stopped.
  assert.deepEqual(
    await attachments.objects.listParts(
      importKey(workspaceId, account.data?.accountId ?? '', importId),
    ),
    [],
  );
});

await test('a part states its length and stays inside the bound of a part', async () => {
  // The declared archive has a full first part and a second part of 10.
  const importId = await startedImport(workspaceId, importPartBytes + 10);
  const part = (partNumber: number, headers: Record<string, string>) =>
    server.app.inject({
      method: 'PUT',
      url: `/api/workspaces/${workspaceId}/imports/${importId}/parts/${String(partNumber)}`,
      headers: {
        ...browser(cookie),
        'content-type': 'application/octet-stream',
        ...headers,
      },
      payload: Buffer.from('0123456789'),
    });
  // A body that states a length past one part is refused before it is read.
  const large = await part(1, {
    'content-length': String(importPartBytes + 1),
  });
  assert.equal(large.statusCode, 413);
  // A number past the last part of the largest archive is refused.
  const far = await part(maxImportParts + 1, { 'content-length': '10' });
  assert.equal(far.statusCode, 400);
  // A part of an import that is not there answers not found.
  const missing = await sendWorkspaceImportPart({
    headers: browser(cookie),
    path: { workspaceId, importId: randomUUID(), partNumber: 1 },
    body: new Blob(['0123456789']),
  });
  assert.equal(responseOf(missing.response).status, 404);
  // The completion of parts that leave a gap makes no archive.
  const gap = await sendWorkspaceImportPart({
    headers: browser(cookie),
    path: { workspaceId, importId, partNumber: 2 },
    body: new Blob(['0123456789']),
  });
  assert.equal(gap.error, undefined, JSON.stringify(gap.error));
  const refused = await completeWorkspaceImport({
    headers: browser(cookie),
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(refused.response).status, 422);
  assert.equal(readProperty(refused.error, 'code'), 'archive_invalid');
  // Another account cannot send to the import of the owner or complete it:
  // the key of the import names the account that started it.
  assert.equal(
    await attachments.objects.size(
      importKey(workspaceId, randomUUID(), importId),
    ),
    null,
  );
});

await test('a start states the size of the archive, which has a bound', async () => {
  const refused = await startWorkspaceImport({
    headers: browser(cookie),
    path: { workspaceId },
    body: { size: maxArchiveBytes + 1 },
  });
  assert.equal(responseOf(refused.response).status, 413);
  assert.equal(readProperty(refused.error, 'code'), 'payload_too_large');
});

await test('an export of more than 1000 notes imports back whole', async (t) => {
  // Issue 243. The import refused an archive of more than 1000 files, and
  // the export writes up to the bound of the format, so a workspace of more
  // notes could not come back through its own export.
  const count = maxFilesPerChangeset + 100;
  const source = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Large source' },
  });
  const sourceId = source.data?.workspaceId ?? '';
  assert.match(sourceId, /^[0-9a-f-]{36}$/);
  const owner = memberActor(account.data?.accountId ?? '', sourceId);
  for (let start = 0; start < count; start += maxFilesPerChangeset) {
    const expectedHeads: Record<string, null> = {};
    const revisions = Array.from(
      { length: Math.min(maxFilesPerChangeset, count - start) },
      (_, offset) => {
        const fileId = randomUUID();
        expectedHeads[fileId] = null;
        const index = start + offset;
        return {
          id: randomUUID(),
          fileId,
          parents: [],
          path: `folder-${String(index % 10)}/note-${String(index)}.md`,
          deleted: false,
          content: workspaceText(`# Note ${String(index)}\n`, 1),
          clientTime: '2026-10-02T00:00:00.000Z',
          message: null,
          restoredFrom: null,
        };
      },
    );
    const input = {
      workspaceId: sourceId,
      mutationId: randomUUID(),
      deviceId: 'integration-seed',
      expectedHeads,
      revisions,
    };
    const accepted = await commitChangeset(
      content,
      owner,
      input,
      `export-seed-${input.mutationId}`,
    );
    assert.equal(accepted.ok, true, JSON.stringify(accepted));
  }
  const header = 'notesapp-export-part';
  const exportRequest = {
    headers: browser(cookie),
    path: { workspaceId: sourceId },
  };
  const checked = await inspectWorkspaceExport({
    ...exportRequest,
    query: { part: 'start' },
  });
  const stalePart = responseOf(checked.response).headers.get(header);
  assert.ok(stalePart);
  const firstId = '00000000-0000-4000-8000-000000000001';
  const inserted = await commitChangeset(
    content,
    owner,
    {
      workspaceId: sourceId,
      mutationId: randomUUID(),
      deviceId: 'integration-seed',
      expectedHeads: { [firstId]: null },
      revisions: [
        {
          id: randomUUID(),
          fileId: firstId,
          parents: [],
          path: 'added-after-check.md',
          deleted: false,
          content: workspaceText('# Added after check\n', 1),
          clientTime: '2026-10-02T00:00:00.000Z',
          message: null,
          restoredFrom: null,
        },
      ],
    },
    'export-insert-after-check',
  );
  assert.equal(inserted.ok, true, JSON.stringify(inserted));
  const refused = await exportWorkspace({
    ...exportRequest,
    query: { part: stalePart },
  });
  assert.equal(responseOf(refused.response).status, 409);
  assert.equal(readProperty(refused.error, 'code'), 'export_part_changed');

  const releasing = Promise.withResolvers<void>();
  const allowRelease = Promise.withResolvers<void>();
  const release = coordination.releaseArchiveJob.bind(coordination);
  let responseClosed = false;
  const emit: unknown = Reflect.get(ServerResponse.prototype, 'emit');
  assert.ok(typeof emit === 'function');
  const responseEvents = t.mock.method(
    ServerResponse.prototype,
    'emit',
    function (this: ServerResponse, ...args: unknown[]) {
      if (
        args[0] === 'close' &&
        this.req.url === exportWorkspaceAddress({ workspaceId: sourceId })
      )
        responseClosed = true;
      return Reflect.apply(emit, this, args);
    },
  );
  const releaseJob = t.mock.method(
    coordination,
    'releaseArchiveJob',
    async (id: string) => {
      releasing.resolve();
      await allowRelease.promise;
      await release(id);
    },
  );
  let received = false;
  const downloading = exportWorkspace({
    ...exportRequest,
    signal: AbortSignal.timeout(15_000),
  }).then((answer) => {
    received = true;
    return answer;
  });
  try {
    await Promise.race([
      releasing.promise,
      delay(10_000, undefined, { ref: false }).then(() =>
        assert.fail('The export did not start releasing its reservation.'),
      ),
    ]);
    assert.equal(responseClosed, false);
    const early = await inspectWorkspaceExport({
      ...exportRequest,
      query: { part: 'start' },
    });
    assert.equal(responseOf(early.response).status, 429);
    assert.equal(received, false);
  } finally {
    allowRelease.resolve();
  }
  const exported = await downloading;
  assert.equal(
    responseOf(exported.response).status,
    200,
    JSON.stringify(exported.error),
  );
  releaseJob.mock.restore();
  responseEvents.mock.restore();
  const archive = await archiveBytes(exported.data);
  const entries = readArchive(archive);
  assert.equal(entries.size, count + 1 + metadataPaths.length);

  const partEntries = new Map<string, Buffer>();
  let part: string | null = 'start';
  for (let index = 0; index < 2; index += 1) {
    assert.ok(part);
    const query: { part: string } = { part };
    const checked = await inspectWorkspaceExport({
      headers: browser(cookie),
      path: { workspaceId: sourceId },
      query,
    });
    const checkedResponse = responseOf(checked.response);
    assert.equal(checkedResponse.status, 200);
    const checkedPart = checkedResponse.headers.get(header);
    assert.ok(checkedPart);
    const downloaded = await exportWorkspace({
      ...exportRequest,
      query: { part: checkedPart },
    });
    assert.equal(downloaded.error, undefined);
    part = responseOf(checked.response).headers.get(
      'notesapp-next-export-part',
    );
    assert.equal(
      responseOf(downloaded.response).headers.get('notesapp-next-export-part'),
      part,
    );
    for (const [path, bytes] of readArchive(
      await archiveBytes(downloaded.data),
    )) {
      if (metadataPaths.includes(path)) continue;
      assert.equal(partEntries.has(path), false);
      partEntries.set(path, bytes);
    }
  }
  assert.equal(part, null);
  assert.deepEqual(
    [...partEntries.keys()].sort(),
    [...entries.keys()].filter((path) => !metadataPaths.includes(path)).sort(),
  );

  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Large target' },
  });
  const targetId = target.data?.workspaceId ?? '';
  const imported = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: {
      file: new File([archive], 'notes.zip', { type: 'application/zip' }),
    },
  });
  assert.equal(imported.error, undefined, JSON.stringify(imported.error));
  assert.deepEqual(imported.data, {
    notes: count + 1,
    attachments: 0,
    skipped: { files: 0, kinds: [] },
  });
  const roundTripExport = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId: targetId },
  });
  const roundTripStatus = responseOf(roundTripExport.response).status;
  assert.equal(
    roundTripStatus,
    200,
    roundTripStatus === 200
      ? undefined
      : await diagnostics.report('round trip export', roundTripExport.error),
  );
  const roundTrip = readArchive(await archiveBytes(roundTripExport.data));
  assert.deepEqual([...roundTrip.keys()].sort(), [...entries.keys()].sort());
  assert.equal(
    roundTrip.get(`folder-3/note-${String(count - 7)}.md`)?.toString('utf8'),
    `# Note ${String(count - 7)}\n`,
  );
});

await test('an export of more than 100 MiB imports back whole', async () => {
  // Issue 243. The import took 100 MiB at the most, while the export wrote
  // up to the bound of the format, so a workspace of many images could not
  // come back through its own export. Both read one bound now.
  const source = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Large images' },
  });
  const sourceId = source.data?.workspaceId ?? '';
  assert.match(sourceId, /^[0-9a-f-]{36}$/);
  const side = 2200;
  const images = 6;
  let imageBytes = 0;
  for (let index = 0; index < images; index += 1) {
    // Noise does not compress, so each image keeps about 18 MiB.
    const png = await sharp(randomBytes(side * side * 4), {
      raw: { width: side, height: side, channels: 4 },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    imageBytes += png.length;
    const uploaded = await uploadAttachment({
      headers: browser(cookie),
      path: { workspaceId: sourceId },
      body: {
        file: new File([png], `noise-${String(index)}.png`, {
          type: 'image/png',
        }),
      },
    });
    assert.ok(uploaded.data, JSON.stringify(uploaded.error));
    const finalized = await finalizeAttachment({
      headers: browser(cookie),
      path: { workspaceId: sourceId, objectId: uploaded.data.objectId },
      body: {
        fileId: randomUUID(),
        revisionId: randomUUID(),
        path: `attachments/noise-${String(index)}.png`,
        digest: uploaded.data.digest,
        mutationId: randomUUID(),
        deviceId: 'integration-device',
      },
    });
    assert.equal(responseOf(finalized.response).status, 200);
  }
  assert.ok(imageBytes > 100 * 1024 * 1024, 'the images pass the old bound');
  const exported = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId: sourceId },
  });
  const archive = await archiveBytes(exported.data);
  // The whole archive is written before the answer, so it states its length.
  assert.equal(
    Number(responseOf(exported.response).headers.get('content-length')),
    archive.length,
  );
  const entries = readArchive(archive);
  assert.equal(entries.size, images + metadataPaths.length);

  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Large images back' },
  });
  const targetId = target.data?.workspaceId ?? '';
  const imported = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: {
      file: new File([archive], 'notes.zip', { type: 'application/zip' }),
    },
  });
  assert.equal(imported.error, undefined, JSON.stringify(imported.error));
  assert.deepEqual(imported.data, {
    notes: 0,
    attachments: images,
    skipped: { files: 0, kinds: [] },
  });
  const back = readArchive(
    await archiveBytes(
      (
        await exportWorkspace({
          headers: browser(cookie),
          path: { workspaceId: targetId },
        })
      ).data,
    ),
  );
  for (const [path, bytes] of entries)
    assert.equal(Buffer.compare(back.get(path) ?? Buffer.alloc(0), bytes), 0);
});

/** The ZIP64 end records of an archive that states `files` files. */
function zip64Archive(files: number): Buffer<ArrayBuffer> {
  const record = Buffer.alloc(56);
  record.writeUInt32LE(0x0606_4b50, 0);
  record.writeBigUInt64LE(44n, 4);
  record.writeBigUInt64LE(BigInt(files), 24);
  record.writeBigUInt64LE(BigInt(files), 32);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x0706_4b50, 0);
  locator.writeUInt32LE(1, 16);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x0605_4b50, 0);
  end.writeUInt16LE(0xffff, 8);
  end.writeUInt16LE(0xffff, 10);
  end.writeUInt32LE(0xffff_ffff, 12);
  end.writeUInt32LE(0xffff_ffff, 16);
  return Buffer.concat([record, locator, end]);
}

/** A zip archive of stored entries of text or bytes, as a desktop writes it. */
function vaultArchive(
  files: readonly (readonly [string, string | Buffer])[],
): Buffer<ArrayBuffer> {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [path, value] of files) {
    const name = Buffer.from(path, 'utf8');
    const data = typeof value === 'string' ? Buffer.from(value, 'utf8') : value;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x0403_4b50, 0);
    local.writeUInt16LE(20, 4);
    // Bit 11 states that the name is UTF-8.
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x0201_4b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, data);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x0605_4b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

await test('an Obsidian vault imports with its links and its pictures', async () => {
  // Record 0172, issue 241. The import refused a picture outside the
  // attachments folder and the settings folder of the vault, and every wiki
  // link stayed text.
  const vault = vaultArchive([
    ['Vault/.obsidian/app.json', '{}'],
    [
      'Vault/Home.md',
      'See [[Plan]] and [[Plan#Next steps|the steps]].\n\n![[Pasted image.png]]\n\n![a dog](img/dog.png)\n\nNo note [[Missing]] and `[[Plan]]` in code.\n',
    ],
    [
      'Vault/Projects/Plan.md',
      '# Plan\n\n## Next steps\n\nBack to [[Home]].\n',
    ],
    ['Vault/Pasted image.png', pngBytes],
    ['Vault/img/dog.png', pngBytes],
    ['.DS_Store', 'not a note'],
  ]);
  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Imported vault' },
  });
  const targetId = target.data?.workspaceId ?? '';
  assert.match(targetId, /^[0-9a-f-]{36}$/);
  const imported = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: {
      file: new File([vault], 'vault.zip', { type: 'application/zip' }),
    },
  });
  assert.equal(imported.error, undefined, JSON.stringify(imported.error));
  assert.deepEqual(imported.data, {
    notes: 2,
    attachments: 2,
    skipped: { files: 2, kinds: ['settings'] },
  });
  const back = readArchive(
    await archiveBytes(
      (
        await exportWorkspace({
          headers: browser(cookie),
          path: { workspaceId: targetId },
        })
      ).data,
    ),
  );
  assert.deepEqual([...back.keys()].sort(), [
    ...metadataPaths,
    'Vault/Home.md',
    'Vault/Projects/Plan.md',
    'attachments/Vault/Pasted image.png',
    'attachments/Vault/img/dog.png',
  ]);
  assert.equal(
    back.get('Vault/Home.md')?.toString('utf8'),
    'See [Plan](Projects/Plan.md) and [the steps](Projects/Plan.md#next-steps).\n\n![Pasted image.png](../attachments/Vault/Pasted%20image.png)\n\n![a dog](../attachments/Vault/img/dog.png)\n\nNo note [[Missing]] and `[[Plan]]` in code.\n',
  );
  assert.equal(
    back.get('Vault/Projects/Plan.md')?.toString('utf8'),
    '# Plan\n\n## Next steps\n\nBack to [Home](../Home.md).\n',
  );
  assert.equal(
    Buffer.compare(
      back.get('attachments/Vault/Pasted image.png') ?? Buffer.alloc(0),
      pngBytes,
    ),
    0,
  );
});

await test('an import refuses blocked and corrupt images before any write', async () => {
  const heif = await sharp({
    create: {
      width: 2,
      height: 2,
      channels: 3,
      background: { r: 40, g: 60, b: 80 },
    },
  })
    .avif()
    .toBuffer();
  const corrupt = Buffer.from('89504e470d0a1a0a0000000d494844', 'hex');
  const stagedUploads = join(storageRoot, 'completed-uploads');
  const files = async () =>
    (await readdir(storageRoot, { recursive: true, withFileTypes: true }))
      .filter(
        (entry) =>
          entry.isFile() && !entry.parentPath.startsWith(`${stagedUploads}/`),
      )
      .map((entry) => join(entry.parentPath, entry.name))
      .sort();
  for (const [name, bytes, detail] of [
    [
      'HEIF',
      heif,
      'The image format is not supported. Use PNG, JPEG, GIF or WebP.',
    ],
    [
      'truncated HEIF',
      heif.subarray(0, heif.readUInt32BE(0)),
      'The image format is not supported. Use PNG, JPEG, GIF or WebP.',
    ],
    [
      'corrupt PNG',
      corrupt,
      'The image cannot be read. Export it as PNG, JPEG, GIF or WebP, then try again.',
    ],
  ] as const) {
    const target = await createWorkspace({
      headers: browser(cookie),
      body: { name: 'Refused image' },
    });
    const targetId = target.data?.workspaceId ?? '';
    assert.match(targetId, /^[0-9a-f-]{36}$/);
    const beforeFiles = await files();
    const archive = vaultArchive([
      ['note.md', '![image](attachments/forged.png)\n'],
      ['attachments/forged.png', bytes],
    ]);
    const refused = await importArchive({
      headers: browser(cookie),
      path: { workspaceId: targetId },
      body: {
        file: new File([archive], 'images.zip', { type: 'application/zip' }),
      },
    });
    assert.equal(responseOf(refused.response).status, 422, name);
    assert.equal(
      responseOf(refused.response).headers.get('content-type'),
      'application/problem+json; charset=utf-8',
    );
    assert.equal(readProperty(refused.error, 'code'), 'invalid_content');
    assert.equal(readProperty(refused.error, 'detail'), detail);
    assert.equal(refused.data, undefined);
    const session = await openSession(database.migrationUrl);
    try {
      const rows = await session.query<{ count: string }>(
        'select count(*)::text as count from attachment_objects where workspace_id = $1',
        [targetId],
      );
      assert.equal(rows[0]?.count, '0', 'no attachment row is stored');
    } finally {
      await session.close();
    }
    assert.deepEqual(
      await files(),
      beforeFiles,
      'no import attempt or attachment bytes remain',
    );
    const exported = await exportWorkspace({
      headers: browser(cookie),
      path: { workspaceId: targetId },
    });
    assert.deepEqual(
      [...readArchive(await archiveBytes(exported.data)).keys()],
      metadataPaths,
    );
  }
});

await test('a backup with hidden notes comes back whole', async () => {
  // Review of record 0172: the import dropped every name that starts with a
  // dot, and an export writes such a note, so a backup lost it in silence.
  const source = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Hidden notes' },
  });
  const sourceId = source.data?.workspaceId ?? '';
  const owner = memberActor(account.data?.accountId ?? '', sourceId);
  const expectedHeads: Record<string, null> = {};
  const revisions = [
    '.ideas/plan.md',
    '.tidynotebook/mine.md',
    '.todo.md',
    'shown.md',
  ].map((path) => {
    const fileId = randomUUID();
    expectedHeads[fileId] = null;
    return {
      id: randomUUID(),
      fileId,
      parents: [],
      path,
      deleted: false,
      content: workspaceText(`# ${path}\n`, 1),
      clientTime: '2026-10-03T00:00:00.000Z',
      message: null,
      restoredFrom: null,
    };
  });
  const input = {
    workspaceId: sourceId,
    mutationId: randomUUID(),
    deviceId: 'integration-seed',
    expectedHeads,
    revisions,
  };
  assert.equal(
    (await commitChangeset(content, owner, input, `hidden-${input.mutationId}`))
      .ok,
    true,
  );
  const archive = await archiveBytes(
    (
      await exportWorkspace({
        headers: browser(cookie),
        path: { workspaceId: sourceId },
      })
    ).data,
  );
  const entries = readArchive(archive);
  assert.deepEqual([...entries.keys()].sort(), [
    '.ideas/plan.md',
    '.tidynotebook/manifest.json',
    '.tidynotebook/mine.md',
    '.tidynotebook/tasks.json',
    '.todo.md',
    'shown.md',
  ]);
  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Hidden notes back' },
  });
  const targetId = target.data?.workspaceId ?? '';
  const imported = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: {
      file: new File([archive], 'notes.zip', { type: 'application/zip' }),
    },
  });
  assert.equal(imported.error, undefined, JSON.stringify(imported.error));
  assert.deepEqual(imported.data, {
    notes: 4,
    attachments: 0,
    skipped: { files: 0, kinds: [] },
  });
  const back = readArchive(
    await archiveBytes(
      (
        await exportWorkspace({
          headers: browser(cookie),
          path: { workspaceId: targetId },
        })
      ).data,
    ),
  );
  for (const [path, bytes] of entries)
    assert.equal(
      Buffer.compare(back.get(path) ?? Buffer.alloc(0), bytes),
      0,
      path,
    );
});

await test('a vault with other files imports its notes and its pictures and names the rest', async () => {
  // Review of record 0172: a canvas or a PDF refused the whole vault, and a
  // picture beside `attachments/` of the same name refused it as one path
  // twice.
  const vault = vaultArchive([
    ['Vault/Board.canvas', '{}'],
    ['Vault/paper.pdf', '%PDF-1.4'],
    ['Vault/.obsidian/app.json', '{}'],
    ['Vault/Home.md', '![[x.png]] and ![b](attachments/x.png)\n'],
    ['x.png', pngBytes],
    ['attachments/x.png', pngBytes],
  ]);
  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Vault of other files' },
  });
  const targetId = target.data?.workspaceId ?? '';
  const imported = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: { file: new File([vault], 'vault.zip', { type: 'application/zip' }) },
  });
  assert.equal(imported.error, undefined, JSON.stringify(imported.error));
  assert.deepEqual(imported.data, {
    notes: 1,
    attachments: 2,
    skipped: { files: 3, kinds: ['canvas', 'pdf', 'settings'] },
  });
  const back = readArchive(
    await archiveBytes(
      (
        await exportWorkspace({
          headers: browser(cookie),
          path: { workspaceId: targetId },
        })
      ).data,
    ),
  );
  assert.deepEqual([...back.keys()].sort(), [
    ...metadataPaths,
    'Vault/Home.md',
    'attachments/x 2.png',
    'attachments/x.png',
  ]);
});

await test('the room of an import counts the notes as their links convert', async (t) => {
  // Review of record 0172: the room and the batches counted the size of a
  // note in the archive, before its wiki links grew into standard links. The
  // check let the import start, the first batch went in, and the store
  // refused a later one, so half of the vault came in.
  // Each link is a paragraph of its own, so no block holds more marks than
  // the grammar reads (record 0182).
  const unit = '[[a b c d]]\n\n';
  const links = 30_000;
  const small: [string, string][] = Array.from(
    { length: maxFilesPerChangeset },
    (_, index) => [`Vault/note-${String(index)}.md`, '# A\n'],
  );
  const vault = vaultArchive([
    ['Vault/a b c d.md', '# A\n'],
    ...small,
    ['Vault/Home.md', unit.repeat(links)],
  ]);
  const archived = unit.length * links;
  const converted = '[a b c d](a%20b%20c%20d.md)\n\n'.length * links;
  assert.ok(converted > archived * 2);
  const notes = small.length + 2;
  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Vault that grows' },
  });
  const targetId = target.data?.workspaceId ?? '';
  // The room holds the reserve of the owner, the overhead of each revision
  // and each changeset, the small notes, and the large note as the archive
  // holds it, but not as it converts.
  const room =
    (1n << 20n) +
    BigInt(notes) * 1024n +
    2n * 512n +
    BigInt(notes * 4) +
    BigInt(Math.floor((archived + converted) / 2));
  t.after(await limitAccountTo(database, account.data?.accountId ?? '', room));
  const refused = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: { file: new File([vault], 'vault.zip', { type: 'application/zip' }) },
  });
  assert.equal(readProperty(refused.error, 'code'), 'quota_exceeded');
  const exported = readArchive(
    await archiveBytes(
      (
        await exportWorkspace({
          headers: browser(cookie),
          path: { workspaceId: targetId },
        })
      ).data,
    ),
  );
  assert.deepEqual([...exported.keys()], metadataPaths);
});

await test('an import refusal names its real cause', async () => {
  // Issue 243. Every refusal of the reader came back as invalid content,
  // whose title names a digest that does not match.
  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Refused target' },
  });
  const targetId = target.data?.workspaceId ?? '';
  const send = (bytes: Buffer<ArrayBuffer>) =>
    importArchive({
      headers: browser(cookie),
      path: { workspaceId: targetId },
      body: {
        file: new File([bytes], 'notes.zip', { type: 'application/zip' }),
      },
    });
  const many = await send(zip64Archive(maxArchiveEntries + 1));
  assert.equal(responseOf(many.response).status, 413);
  assert.equal(readProperty(many.error, 'code'), 'archive_too_many_files');
  assert.equal(
    readProperty(many.error, 'title'),
    'The archive holds more files than one import can take.',
  );
  assert.match(
    String(readProperty(many.error, 'detail')),
    /65534 files at the most/,
  );
  const broken = await send(Buffer.from('this is not a zip archive at all'));
  assert.equal(responseOf(broken.response).status, 422);
  assert.equal(readProperty(broken.error, 'code'), 'archive_invalid');
  assert.equal(
    readProperty(broken.error, 'title'),
    'The file is not a zip archive that this server can read.',
  );
  for (const problem of [many.error, broken.error])
    assert.doesNotMatch(String(readProperty(problem, 'title')), /digest/);
});

/** The files that the stores of this server are writing now. */
async function filesBeingWritten(): Promise<number> {
  const folder = join(storageRoot, 'tmp');
  const names = await readdir(folder).catch(() => []);
  return names.filter((name) => name.startsWith('object-')).length;
}

/** Waits for a state of the server that no answer states. */
async function until(
  check: () => Promise<boolean>,
  what: string,
): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`The server never reached the state: ${what}.`);
}

await test(
  'a part that ends before it is whole leaves no part and no file',
  { timeout: 30_000 },
  async () => {
    // Review of issue 243. A body that ended early never finished the reader,
    // so the import waited for ever and its file kept its bytes. A part of
    // an import holds the same rule (record 0192).
    const importId = await startedImport(workspaceId, 1024 * 1024);
    const body = new PassThrough();
    body.write(Buffer.alloc(64 * 1024, 0x50));
    const answered = server.app.inject({
      method: 'PUT',
      url: `/api/workspaces/${workspaceId}/imports/${importId}/parts/1`,
      headers: {
        ...browser(cookie),
        'content-type': 'application/octet-stream',
        'content-length': String(1024 * 1024),
      },
      payload: body,
    });
    await until(
      async () => (await filesBeingWritten()) > 0,
      'the part reaches the store',
    );
    // The sender is gone, so nobody reads an answer. The injected request
    // reports the closed connection as its failure.
    body.destroy(new Error('The connection of the sender closed.'));
    await assert.rejects(answered, /The connection of the sender closed/);
    await until(
      async () => (await filesBeingWritten()) === 0,
      'the store removes the file of the part',
    );
    assert.deepEqual(
      await attachments.objects.listParts(
        importKey(workspaceId, account.data?.accountId ?? '', importId),
      ),
      [],
    );
  },
);

await test('archive job limits refuse exports before any planning reads', async (t) => {
  // Review of issue 243, record 0170. Nothing bounded how many imports and
  // exports ran at once, so their disk and their database work had no bound.
  const held = randomUUID();
  const ownerId = account.data?.accountId ?? '';
  // The job of the test before ends as its answer ends, so this waits for its
  // release, and a job that never ends fails here.
  await until(
    async () =>
      (
        await coordination.reserveArchiveJob(
          held,
          ownerId,
          60_000,
          { account: 1, installation: archiveJobsPerInstallation },
          0,
        )
      ).state === 'reserved',
    'every earlier archive job of the owner ends',
  );
  const plan = t.mock.method(attachments, 'archivePlan');
  const tasks = t.mock.method(attachments, 'taskArchive');
  try {
    for (const exportRequest of [exportWorkspace, inspectWorkspaceExport]) {
      const refused = await exportRequest({
        headers: browser(cookie),
        path: { workspaceId },
      });
      assert.equal(responseOf(refused.response).status, 429);
      assert.equal(
        responseOf(refused.response).headers.get('retry-after'),
        '30',
      );
    }
  } finally {
    await coordination.releaseArchiveJob(held);
  }
  const others = Array.from({ length: archiveJobsPerInstallation }, () =>
    randomUUID(),
  );
  await provisionAccounts(database.migrationUrl, others);
  const jobs = others.map(() => randomUUID());
  for (const [index, job] of jobs.entries())
    await coordination.reserveArchiveJob(
      job,
      others[index] ?? '',
      60_000,
      { account: 1, installation: archiveJobsPerInstallation },
      0,
    );
  try {
    const busy = await exportWorkspace({
      headers: browser(cookie),
      path: { workspaceId },
    });
    assert.equal(responseOf(busy.response).status, 503);
    assert.equal(readProperty(busy.error, 'code'), 'archive_jobs_busy');
    assert.equal(responseOf(busy.response).headers.get('retry-after'), '30');
  } finally {
    for (const job of jobs) await coordination.releaseArchiveJob(job);
  }
  assert.equal(plan.mock.callCount(), 0);
  assert.equal(tasks.mock.callCount(), 0);
  // A job that ended frees its place.
  const free = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId },
  });
  assert.equal(responseOf(free.response).status, 200);
});

await test('an import counts the room that the other running imports may take', async () => {
  // Review of record 0170. An import checked the free space before it
  // reserved its job, so two imports that started together both saw the
  // whole free space and could fill the volume together.
  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Room target' },
  });
  const targetId = target.data?.workspaceId ?? '';
  const send = () =>
    importArchive({
      headers: browser(cookie),
      path: { workspaceId: targetId },
      body: {
        file: new File(
          [storedArchive([['room/note.md', '# Room\n']])],
          'notes.zip',
          { type: 'application/zip' },
        ),
      },
    });
  const other = randomUUID();
  await provisionAccounts(database.migrationUrl, [other]);
  const held = randomUUID();
  let keptImport = '';
  const volume = await statfs(storageRoot);
  // The other job is an import of another process that may still write as
  // many bytes as the volume has free now.
  const reserved = await coordination.reserveArchiveJob(
    held,
    other,
    60_000,
    { account: 1, installation: archiveJobsPerInstallation },
    volume.bavail * volume.bsize,
  );
  assert.equal(reserved.state, 'reserved');
  try {
    // A later reservation reads the disk of the earlier one under its lock.
    const probe = randomUUID();
    const later = await coordination.reserveArchiveJob(
      probe,
      account.data?.accountId ?? '',
      60_000,
      { account: 1, installation: archiveJobsPerInstallation },
      0,
    );
    await coordination.releaseArchiveJob(probe);
    assert.deepEqual(later, {
      state: 'reserved',
      otherDiskBytes: volume.bavail * volume.bsize,
    });
    const refused = await send();
    assert.equal(responseOf(refused.response).status, 507);
    assert.equal(readProperty(refused.error, 'code'), 'storage_full');
    // A refusal before the join keeps the parts, so the same import
    // completes once there is room (record 0192).
    const kept = storedArchive([['room/kept.md', '# Kept\n']]);
    const importId = await startedImport(targetId, kept.length);
    const sent = await sendWorkspaceImportPart({
      headers: browser(cookie),
      path: { workspaceId: targetId, importId, partNumber: 1 },
      body: new Blob([kept]),
    });
    assert.equal(sent.error, undefined, JSON.stringify(sent.error));
    const full = await completeWorkspaceImport({
      headers: browser(cookie),
      path: { workspaceId: targetId, importId },
    });
    assert.equal(responseOf(full.response).status, 507);
    keptImport = importId;
  } finally {
    await coordination.releaseArchiveJob(held);
  }
  const completed = await completeWorkspaceImport({
    headers: browser(cookie),
    path: { workspaceId: targetId, importId: keptImport },
  });
  assert.equal(responseOf(completed.response).status, 200);
  assert.equal(completed.data?.notes, 1);
  // The refused import released its own job, and the room is free again.
  const imported = await send();
  assert.equal(responseOf(imported.response).status, 200);
  assert.equal(imported.data?.notes, 1);
});

await test('the check of an export sends the exact archive headers and no body', async () => {
  // Review of issue 243, record 0178. A HEAD ran the whole export, and the
  // browser that reads the export address itself needs a check before it.
  // The job of the test before ends as its answer ends, so this waits for it.
  let full = await exportWorkspace({
    headers: browser(cookie),
    path: { workspaceId },
  });
  await until(async () => {
    if (responseOf(full.response).status === 200) return true;
    full = await exportWorkspace({
      headers: browser(cookie),
      path: { workspaceId },
    });
    return false;
  }, 'the export of the owner answers');
  const sent = responseOf(full.response);
  const length = (await archiveBytes(full.data)).length;
  // The served answer is a download with its exact length.
  assert.match(
    sent.headers.get('content-disposition') ?? '',
    /^attachment; filename="notes\.zip"/,
  );
  assert.equal(Number(sent.headers.get('content-length')), length);
  assert.equal(sent.headers.get('x-content-type-options'), 'nosniff');
  let checked = await inspectWorkspaceExport({
    headers: browser(cookie),
    path: { workspaceId },
  });
  await until(async () => {
    if (responseOf(checked.response).status === 200) return true;
    checked = await inspectWorkspaceExport({
      headers: browser(cookie),
      path: { workspaceId },
    });
    return false;
  }, 'the check of the export answers');
  const answer = responseOf(checked.response);
  assert.equal(Number(answer.headers.get('content-length')), length);
  assert.match(
    answer.headers.get('content-disposition') ?? '',
    /^attachment; filename="notes\.zip"/,
  );
  assert.equal(await answer.text(), '');
});

await test('an export that a page of another site asks for is refused', async () => {
  // Record 0178. The browser reads the export address itself with the
  // session cookie, so a navigation from another site must start no job.
  for (const ask of [exportWorkspace, inspectWorkspaceExport]) {
    const refused = await ask({
      headers: { ...browser(cookie), 'sec-fetch-site': 'cross-site' },
      path: { workspaceId },
    });
    assert.equal(responseOf(refused.response).status, 403);
  }
  const own = await inspectWorkspaceExport({
    headers: { ...browser(cookie), 'sec-fetch-site': 'same-origin' },
    path: { workspaceId },
  });
  assert.equal(responseOf(own.response).status, 200);
});

await test('the generated address of an export is the address that serves it', async () => {
  // Record 0178. The address that a browser reads comes from the contract,
  // so no feature code writes it.
  const address = exportWorkspaceAddress({ workspaceId });
  assert.equal(
    address,
    `${server.baseUrl}/api/workspaces/${workspaceId}/export`,
  );
  const answer = await server.app.inject({
    method: 'GET',
    url: new URL(address).pathname,
    headers: browser(cookie),
  });
  assert.equal(answer.statusCode, 200);
  assert.equal(answer.headers['content-type'], 'application/zip');
});

await test('a name in another Unicode form of a live note is that note', async () => {
  // Review of issue 243. The checks compared the paths of the archive as
  // they came, and the commit stored them in NFC.
  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Forms' },
  });
  const targetId = target.data?.workspaceId ?? '';
  const nfc = 'Café.md';
  const created = await createFile({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: {
      fileId: randomUUID(),
      path: nfc,
      document: firstSave('# Café\n'),
      ...ids(),
    },
  });
  assert.equal(created.error, undefined, JSON.stringify(created.error));
  const refused = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: {
      file: new File(
        [
          storedArchive([
            ...Array.from(
              { length: maxFilesPerChangeset },
              (_, index): [string, string] => [
                `first/note-${String(index)}.md`,
                '# Early\n',
              ],
            ),
            [nfc.normalize('NFD'), '# Again\n'],
          ]),
        ],
        'forms.zip',
        { type: 'application/zip' },
      ),
    },
  });
  assert.equal(responseOf(refused.response).status, 409);
  assert.equal(readProperty(refused.error, 'code'), 'path_conflict');
  const exported = readArchive(
    await archiveBytes(
      (
        await exportWorkspace({
          headers: browser(cookie),
          path: { workspaceId: targetId },
        })
      ).data,
    ),
  );
  assert.deepEqual([...exported.keys()], [...metadataPaths, nfc]);
});

await test('an archive of macOS imports its long names in NFD', async () => {
  // Review of the bound of a name. The reader compared the stored bytes of
  // each name with the limit of a path, so a name within the limit in NFC
  // that macOS stored in NFD, and the AppleDouble file of macOS beside a note
  // near the limit, refused the whole archive.
  // Four segments of the most bytes that one segment holds in NFC.
  const nearLimit = (letter: string, bytes: number): string => {
    const count = maxSegmentBytes / bytes;
    const folder = letter.repeat(count);
    return `${[folder, folder, folder].join('/')}/${letter.repeat(count - 3 / bytes)}.md`;
  };
  const korean = nearLimit('한', 3);
  const ascii = nearLimit('a', 1);
  assert.ok(Buffer.byteLength(ascii) <= maxPathBytes);
  assert.ok(Buffer.byteLength(ascii) > maxPathBytes - 2);
  const appleDouble = (path: string): string => {
    const slash = path.lastIndexOf('/');
    return `__MACOSX/${path.slice(0, slash)}/._${path.slice(slash + 1)}`;
  };
  const nfd = korean.normalize('NFD');
  assert.ok(Buffer.byteLength(nfd) > 2 * maxPathBytes);
  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Long names' },
  });
  const targetId = target.data?.workspaceId ?? '';
  const imported = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: {
      file: new File(
        [
          storedArchive([
            [nfd, '# Korean\n'],
            [appleDouble(nfd), 'resource fork'],
            [ascii, '# Long\n'],
            [appleDouble(ascii), 'resource fork'],
          ]),
        ],
        'mac.zip',
        { type: 'application/zip' },
      ),
    },
  });
  assert.equal(imported.error, undefined, JSON.stringify(imported.error));
  assert.deepEqual(imported.data, {
    notes: 2,
    attachments: 0,
    skipped: { files: 2, kinds: ['settings'] },
  });
  const back = readArchive(
    await archiveBytes(
      (
        await exportWorkspace({
          headers: browser(cookie),
          path: { workspaceId: targetId },
        })
      ).data,
    ),
  );
  assert.deepEqual(
    [...back.keys()].sort(),
    [...metadataPaths, ascii, korean].sort(),
  );
});

await test('a note that a late batch refuses stops the import before any commit', async () => {
  // Review of issue 243. A note that the grammar refuses in a late batch left
  // the earlier batches committed.
  const target = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Late refusal' },
  });
  const targetId = target.data?.workspaceId ?? '';
  const files: [string, string][] = Array.from(
    { length: maxFilesPerChangeset + 10 },
    (_, index) => [
      `many/note-${String(index)}.md`,
      `# Note ${String(index)}\n`,
    ],
  );
  files.push(['many/deep.md', `${'> '.repeat(200)}deep\n`]);
  const refused = await importArchive({
    headers: browser(cookie),
    path: { workspaceId: targetId },
    body: {
      file: new File([storedArchive(files)], 'late.zip', {
        type: 'application/zip',
      }),
    },
  });
  assert.equal(responseOf(refused.response).status, 422);
  assert.equal(readProperty(refused.error, 'code'), 'unrenderable_note');
  // The note nests too deeply, and the answer says so and names the note.
  // It read as a note that is too large, with no name.
  assert.equal(
    readProperty(refused.error, 'detail'),
    'The note "many/deep" in the zip file has too many levels of lists, quotes or HTML. Remove some levels, then import again.',
  );
  const exported = readArchive(
    await archiveBytes(
      (
        await exportWorkspace({
          headers: browser(cookie),
          path: { workspaceId: targetId },
        })
      ).data,
    ),
  );
  assert.deepEqual([...exported.keys()], metadataPaths);
});

await test('a workspace export can read a note batch for more than one second', async (t) => {
  const workspace = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Bulk read limit' },
  });
  assert.ok(workspace.data);
  const path = { workspaceId: workspace.data.workspaceId };
  const note = await createFile({
    headers: browser(cookie),
    path,
    body: {
      fileId: randomUUID(),
      path: 'bulk.md',
      document: firstSave('# Bulk\n'),
      ...ids(),
    },
  });
  assert.equal(note.error, undefined);
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let waited = false;
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = args[0];
      if (typeof sql === 'string' && sql.includes('SELECT r.id, c.markdown')) {
        waited = true;
        args[0] = sql.replace(
          'FROM revisions r',
          'FROM revisions r CROSS JOIN pg_sleep(1.15)',
        );
      }
      return Reflect.apply(query, this, args);
    },
  );
  const result = await exportWorkspace({ headers: browser(cookie), path });
  assert.equal(waited, true);
  assert.equal(
    responseOf(result.response).status,
    200,
    JSON.stringify(result.error),
  );
  assert.equal(
    readArchive(await archiveBytes(result.data))
      .get('bulk.md')
      ?.toString(),
    '# Bulk\n',
  );
});

type PlanNode = {
  readonly 'Node Type'?: string;
  readonly 'Relation Name'?: string;
  readonly 'Index Cond'?: string;
  readonly 'Recheck Cond'?: string;
  readonly 'Join Filter'?: string;
  readonly Plans?: readonly PlanNode[];
};

/** Every node of an EXPLAIN (FORMAT JSON) plan tree. */
function planNodes(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(planNodes)];
}

await test('the export statements look up each revision and content by its full key when the statistics do not know the workspace', async (t) => {
  // Task T-139. After autoanalyze saw only another workspace, the planner
  // estimated one row for a new workspace, compared the content digest in a
  // join filter, and read every content row of the workspace for each file.
  // An export of 1101 notes then passed the bulk read limit and answered 503.
  const owner = new pg.Pool({
    connectionString: database.migrationUrl,
    max: 1,
  });
  const runtime = new pg.Pool({
    connectionString: database.runtimeUrl,
    max: 1,
  });
  const tables = ['files', 'revisions', 'contents'];
  t.after(async () => {
    try {
      for (const table of tables)
        await owner.query(`ALTER TABLE ${table} RESET (autovacuum_enabled)`);
      await owner.query(`ANALYZE ${tables.join(', ')}`);
    } finally {
      await Promise.all([owner.end(), runtime.end()]);
    }
  });
  // PostgreSQL plans with the real size of each table, so the tables need
  // enough rows that a key lookup is cheaper than a scan of the table.
  const seeded = await createWorkspace({
    headers: browser(cookie),
    body: { name: 'Plan statistics' },
  });
  const known = seeded.data?.workspaceId ?? '';
  assert.match(known, /^[0-9a-f-]{36}$/);
  const expectedHeads: Record<string, null> = {};
  const revisions = Array.from({ length: maxFilesPerChangeset }, (_, index) => {
    const fileId = randomUUID();
    expectedHeads[fileId] = null;
    return {
      id: randomUUID(),
      fileId,
      parents: [],
      path: `plan-${String(index)}.md`,
      deleted: false,
      content: workspaceText(`# Plan ${String(index)}\n`, 1),
      clientTime: '2026-12-08T00:00:00.000Z',
      message: null,
      restoredFrom: null,
    };
  });
  const mutationId = randomUUID();
  const accepted = await commitChangeset(
    content,
    memberActor(account.data?.accountId ?? '', known),
    {
      workspaceId: known,
      mutationId,
      deviceId: 'integration-seed',
      expectedHeads,
      revisions,
    },
    `plan-seed-${mutationId}`,
  );
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  // Autoanalyze must not replace the statistics below before the plans.
  for (const table of tables)
    await owner.query(`ALTER TABLE ${table} SET (autovacuum_enabled = false)`);
  const unknown = randomUUID();
  for (const table of tables) {
    const relation = await owner.query<{ restored: boolean }>(
      `SELECT pg_restore_relation_stats('schemaname', 'public', 'relname', $1::text,
         'reltuples', 1000000::real, 'relpages', 20000::integer) AS restored`,
      [table],
    );
    assert.equal(relation.rows[0]?.restored, true, table);
    const attribute = await owner.query<{ restored: boolean }>(
      `SELECT pg_restore_attribute_stats('schemaname', 'public', 'relname', $1::text,
         'attname', 'workspace_id'::text, 'inherited', false, 'null_frac', 0::real,
         'avg_width', 16::integer, 'n_distinct', 2::real,
         'most_common_vals', $2::text, 'most_common_freqs', '{0.999999}'::real[]) AS restored`,
      [table, `{${known}}`],
    );
    assert.equal(attribute.rows[0]?.restored, true, table);
  }
  const statements = [
    {
      name: 'plan by path',
      text: archivePlanByPath,
      values: [unknown, null, 1000],
    },
    {
      name: 'plan by ID',
      text: archivePlanById,
      values: [unknown, null, 1001],
    },
    {
      name: 'notes',
      text: archiveNotes,
      values: [unknown, [randomUUID(), randomUUID()]],
    },
  ];
  const client = await runtime.connect();
  try {
    await client.query("SET plan_cache_mode = 'force_custom_plan'");
    for (const { name, text, values } of statements) {
      await client.query(`PREPARE archive_statement AS ${text}`);
      const literals = values.map((value) =>
        value === null
          ? 'NULL'
          : `'${Array.isArray(value) ? `{${value.join(',')}}` : String(value)}'`,
      );
      const { rows } = await client.query<{
        'QUERY PLAN': { Plan: PlanNode }[];
      }>(
        `EXPLAIN (FORMAT JSON) EXECUTE archive_statement(${literals.join(', ')})`,
      );
      await client.query('DEALLOCATE archive_statement');
      const plan = rows[0]?.['QUERY PLAN'][0]?.Plan;
      assert.ok(plan, `${name}: no plan`);
      const nodes = planNodes(plan);
      const report = JSON.stringify(plan);
      assert.deepEqual(
        nodes.filter((node) => node['Join Filter'] !== undefined),
        [],
        `${name}: ${report}`,
      );
      for (const [relation, key] of [
        ['revisions', /\bid = /],
        ['contents', /\bdigest = /],
      ] as const) {
        const scans = nodes.filter(
          (node) => node['Relation Name'] === relation,
        );
        assert.ok(scans.length > 0, `${name}: no ${relation} scan: ${report}`);
        for (const scan of scans) {
          // An index scan states the key in its index condition, and a
          // bitmap heap scan in the condition that its index scan gave.
          const condition = scan['Index Cond'] ?? scan['Recheck Cond'] ?? '';
          assert.match(
            scan['Node Type'] ?? '',
            /^(?:Index Scan|Index Only Scan|Bitmap Heap Scan)$/,
            `${name}: ${report}`,
          );
          assert.match(condition, /workspace_id = /, `${name}: ${report}`);
          assert.match(condition, key, `${name}: ${report}`);
        }
      }
    }
  } finally {
    client.release();
  }
});

// Teardown
await server.close();
await auth.close();
await authPool.end();
await attachments.close();
await coordination.close();
await content.close();
await identity.close();
await diagnostics.close();
await rm(storageRoot, { recursive: true, force: true });
await database.destroy();
