/**
 * The bounds of an import in parts on the disk of the server (record 0192).
 *
 * The import parts used to skip the check of the free space that the single
 * body of an import had, an account could hold any number of open imports,
 * and a client that failed left its parts for a day. The file store of this
 * file states a room that the test sets, so each refusal is reached without
 * filling a disk.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs, { mkdtemp, readdir, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import pg from 'pg';
import { S3ServiceException } from '@aws-sdk/client-s3';
import type {
  Actor,
  TransactOptions,
  WorkspaceTransaction,
} from '@notesapp/core';
import {
  abortWorkspaceImport,
  completeWorkspaceImport,
  configureClient,
  getAccount,
  listWorkspaces,
  sendWorkspaceImportPart,
  signInWithPassword,
  startWorkspaceImport,
} from '@notesapp/api-client';
import {
  archiveDiskReserveBytes,
  bootstrapOwner,
  coordinatedArchiveJobs,
  createAuth,
  createAuthPool,
  createAuthProtocol,
  createHandlers,
  createIdentityAdapter,
  loadServerConfig,
  sessionAllowedBy,
} from '@notesapp/server';
import {
  createDocumentService,
  importKey,
  openAttachmentStore,
  openCoordination,
  openFileObjectStore,
  openIdentityStore,
  openWorkspaceStore,
  provisionAccounts,
  type ObjectStore,
} from '@notesapp/storage-server';
import { createDisposableDatabase } from './support/database.ts';
import { startTestServer } from './support/server.ts';
import { storedArchive } from './support/zip.ts';

function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

function readProperty(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  return Object.fromEntries(Object.entries(value))[key];
}

function cookieHeader(values: readonly string[]): string {
  return values
    .map((entry) => (entry.split(';')[0] ?? '').trim())
    .filter((entry) => entry !== '' && !entry.endsWith('='))
    .join('; ');
}

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'notesapp-import-parts-'));

/** The room that the store states, which each test sets. */
let statedRoom = Number.MAX_SAFE_INTEGER;
const files = openFileObjectStore(storageRoot);
const objects: ObjectStore = {
  ...files,
  room: () => Promise.resolve(statedRoom),
};

const identity = openIdentityStore(database.runtimeUrl);
const content = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  { poolSize: 4 },
);
const attachments = openAttachmentStore(database.runtimeUrl, objects, {
  poolSize: 4,
});
const coordination = openCoordination(database.runtimeUrl, { poolSize: 2 });
const environment: Record<string, string> = {
  NOTESAPP_ORIGIN: 'http://127.0.0.1',
  NOTESAPP_DATABASE_URL: database.runtimeUrl,
  NOTESAPP_AUTH_DATABASE_URL: database.authUrl,
  NOTESAPP_STORAGE_ROOT: storageRoot,
  NOTESAPP_AUTH_SECRET: 'import-parts-test-secret-0123456789abcdef',
  NOTESAPP_LOG_LEVEL: 'silent',
  NOTESAPP_MAX_BODY_BYTES: '1048576',
  NOTESAPP_MAX_HEADER_BYTES: '16384',
  NOTESAPP_REQUEST_TIMEOUT_MS: '60000',
};
const config = loadServerConfig(environment);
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
  environment,
  handlers: (value) =>
    createHandlers(value, undefined, {
      store: identity,
      content,
      attachments,
      archiveJobs: coordinatedArchiveJobs(coordination),
    }),
  identity: adapter.resolver,
  protocols: [createAuthProtocol(config, auth.auth)],
});
configureClient(server.baseUrl, undefined);

await bootstrapOwner({
  config,
  email: 'parts-owner@notes.invalid',
  name: 'PartsOwner',
  password: 'a-strong-parts-password',
});
const signedIn = await signInWithPassword({
  headers: { origin: 'http://127.0.0.1' },
  body: {
    email: 'parts-owner@notes.invalid',
    password: 'a-strong-parts-password',
  },
});
const headers = {
  origin: 'http://127.0.0.1',
  cookie: cookieHeader(responseOf(signedIn.response).headers.getSetCookie()),
};
const accountId =
  (await getAccount({ headers })).data?.accountId ?? randomUUID();
const workspaceId =
  (await listWorkspaces({ headers })).data?.workspaces[0]?.workspaceId ?? '';

/** Starts an import of `size` bytes, and answers the generated answer. */
function start(size: number) {
  return startWorkspaceImport({
    headers,
    path: { workspaceId },
    body: { size },
  });
}

/** Sends one part of an import. */
function part(
  importId: string,
  partNumber: number,
  bytes: Uint8Array<ArrayBuffer>,
) {
  return sendWorkspaceImportPart({
    headers,
    path: { workspaceId, importId, partNumber },
    body: new Blob([bytes]),
  });
}

/** The parts that the store holds for an import of the owner. */
function partsOf(importId: string) {
  return objects.listParts(importKey(workspaceId, accountId, importId));
}

await test('a start and a part that the disk cannot hold answer storage_full', async () => {
  // Review of record 0192. The single body of an import was refused before
  // it was read when the free space could not hold it, and the parts were
  // not, so an import could fill the disk part by part.
  statedRoom = archiveDiskReserveBytes + 100;
  const tooLarge = await start(101);
  assert.equal(responseOf(tooLarge.response).status, 507);
  assert.equal(readProperty(tooLarge.error, 'code'), 'storage_full');
  const started = await start(100);
  assert.equal(started.error, undefined, JSON.stringify(started.error));
  const importId = started.data?.importId ?? '';
  // The disk fills while the parts arrive.
  statedRoom = archiveDiskReserveBytes + 99;
  const refused = await part(importId, 1, new Uint8Array(100));
  assert.equal(responseOf(refused.response).status, 507);
  assert.equal(readProperty(refused.error, 'code'), 'storage_full');
  assert.deepEqual(await partsOf(importId), []);
  statedRoom = archiveDiskReserveBytes + 100;
  const fits = await part(importId, 1, new Uint8Array(100));
  assert.equal(fits.error, undefined, JSON.stringify(fits.error));
  statedRoom = Number.MAX_SAFE_INTEGER;
});

await test('the parts keep to the size that the start declared', async () => {
  // Codex review of PR 288. The start checked the size that it declared and
  // kept it nowhere, so a start of 1 byte could send and complete a whole
  // archive, past the room that the check counted.
  const importId = (await start(1)).data?.importId ?? '';
  const larger = await part(importId, 1, new Uint8Array(10));
  assert.equal(responseOf(larger.response).status, 413);
  const after = await part(importId, 2, new Uint8Array(1));
  assert.equal(responseOf(after.response).status, 400);
  assert.deepEqual(await partsOf(importId), []);
  const declared = (await start(10)).data?.importId ?? '';
  const smaller = await part(declared, 1, new Uint8Array(9));
  assert.equal(responseOf(smaller.response).status, 400);
  assert.deepEqual(await partsOf(declared), []);
  // A completion with no part makes no archive.
  const empty = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId: declared },
  });
  assert.equal(responseOf(empty.response).status, 422);
  assert.equal(readProperty(empty.error, 'code'), 'archive_invalid');
});

await test('an account holds one open import', async () => {
  // Review of record 0192. Each failed try of a client left up to 4 GiB of
  // parts for a day, and nothing bounded how many an account held.
  const first = (await start(10)).data?.importId ?? '';
  assert.equal((await part(first, 1, new Uint8Array(10))).error, undefined);
  const second = (await start(10)).data?.importId ?? '';
  assert.notEqual(second, first);
  // The second start removed the first import and its parts.
  assert.equal(await partsOf(first), null);
  const late = await part(first, 2, new Uint8Array(10));
  assert.equal(responseOf(late.response).status, 404);
  assert.deepEqual(await partsOf(second), []);
});

await test('a client that fails removes its import', async () => {
  // Review of record 0192. The client had no way to give back the room of
  // an import that failed, so the parts waited for the daily cleanup.
  const importId = (await start(10)).data?.importId ?? '';
  assert.equal((await part(importId, 1, new Uint8Array(10))).error, undefined);
  const removed = await abortWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.deepEqual(removed.data, { removed: true });
  assert.equal(await partsOf(importId), null);
  // A second removal changes nothing and answers the same.
  const again = await abortWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.deepEqual(again.data, { removed: true });
  const completed = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(completed.response).status, 404);
});

await test('an import in parts still imports when the disk has room', async () => {
  const archive = storedArchive([['room/parts.md', '# Parts\n']]);
  const importId = (await start(archive.length)).data?.importId ?? '';
  assert.equal((await part(importId, 1, archive)).error, undefined);
  const completed = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(completed.error, undefined, JSON.stringify(completed.error));
  assert.equal(completed.data?.notes, 1);
});

for (const result of ['refused', 'pending'] as const) {
  await test(
    `the import stops when lease renewal is ${result}`,
    { timeout: 5_000 },
    async (t) => {
      const archive = storedArchive([[`lease-${result}.md`, '# Lease\n']]);
      const importId = (await start(archive.length)).data?.importId ?? '';
      const key = importKey(workspaceId, accountId, importId);
      assert.equal((await part(importId, 1, archive)).error, undefined);

      const read = Promise.withResolvers<void>();
      let sent = false;
      const stream = new Readable({
        read() {
          if (sent) return;
          sent = true;
          this.push(archive.subarray(0, 1));
          read.resolve();
        },
      });
      const pendingRenewal = Promise.withResolvers<boolean>();
      const allowRelease = Promise.withResolvers<void>();
      const release = coordination.releaseArchiveJob.bind(coordination);
      t.mock.method(objects, 'read', () => Promise.resolve(stream));
      const renew = t.mock.method(coordination, 'renewArchiveJob', () => {
        if (result === 'refused') return Promise.resolve(false);
        return pendingRenewal.promise;
      });
      const releaseJob = t.mock.method(
        coordination,
        'releaseArchiveJob',
        async (id: string) => {
          await allowRelease.promise;
          await release(id);
        },
      );
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const completing = completeWorkspaceImport({
        headers,
        path: { workspaceId, importId },
        signal: AbortSignal.timeout(4_000),
      });
      await Promise.race([read.promise, completing]);
      t.mock.timers.tick(20_000);
      assert.equal(renew.mock.callCount(), 1);
      if (result === 'pending') {
        t.mock.timers.tick(39_000);
        assert.equal(stream.destroyed, false);
        t.mock.timers.tick(2_000);
        assert.equal(stream.destroyed, true);
      }

      const failed = await completing;
      if (result === 'pending') {
        t.mock.timers.tick(20_000);
        pendingRenewal.reject(new Error('Database unavailable.'));
      }
      assert.equal(responseOf(failed.response).status, 503);
      assert.ok(failed.response?.headers.has('retry-after'));
      assert.equal(readProperty(failed.error, 'code'), 'storage_unavailable');
      assert.match(
        String(readProperty(failed.error, 'detail')),
        /reserved for the import\. Try again/,
      );
      assert.equal(stream.destroyed, true);
      assert.deepEqual(await readdir(join(storageRoot, 'tmp')), []);
      assert.equal(await objects.size(key), archive.length);
      assert.equal(releaseJob.mock.callCount(), 1);
      const releasing = releaseJob.mock.calls[0]?.result;

      t.mock.timers.reset();
      t.mock.restoreAll();
      allowRelease.resolve();
      await releasing;
      const retried = await completeWorkspaceImport({
        headers,
        path: { workspaceId, importId },
      });
      assert.equal(retried.error, undefined, JSON.stringify(retried.error));
      assert.equal(retried.data?.notes, 1);
      assert.equal(await objects.size(key), null);
    },
  );
}

for (const failure of ['quota timeout', 'takeover before write'] as const) {
  await test(`the same import can retry after ${failure}`, async (t) => {
    const archive = storedArchive([[`${failure}.md`, '# Lease\n']]);
    const importId = (await start(archive.length)).data?.importId ?? '';
    const path = { workspaceId, importId };
    const key = importKey(workspaceId, accountId, importId);
    assert.equal((await part(importId, 1, archive)).error, undefined);

    const admin = new pg.Pool({
      connectionString: database.migrationUrl,
      max: 1,
    });
    t.after(() => admin.end());
    if (failure === 'quota timeout') {
      t.mock.method(attachments, 'workspaceRoom', () => {
        throw Object.assign(new Error('Quota query timed out.'), {
          code: '57014',
        });
      });
    } else {
      const transact = content.transact.bind(content);
      t.mock.method(content, 'transact', async function <
        T,
      >(actor: Actor, scope: string, run: (tx: WorkspaceTransaction) => Promise<T>, options?: TransactOptions): Promise<T> {
        if (options?.workload === 'changeset') {
          const removed = await admin.query(
            'delete from archive_jobs where account_id = $1',
            [accountId],
          );
          assert.equal(removed.rowCount, 1);
        }
        return transact(actor, scope, run, options);
      });
    }

    const refused = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(refused.response).status, 503);
    assert.equal(readProperty(refused.error, 'code'), 'storage_unavailable');
    assert.equal(await objects.size(key), archive.length);
    t.mock.restoreAll();

    const retried = await completeWorkspaceImport({ headers, path });
    assert.equal(retried.error, undefined, JSON.stringify(retried.error));
    assert.equal(retried.data?.notes, 1);
    assert.equal(await objects.size(key), null);
  });
}

await test('an expired import can commit while the row blocks takeover', async (t) => {
  const archive = storedArchive([['held-lease.md', '# Lease\n']]);
  const importId = (await start(archive.length)).data?.importId ?? '';
  assert.equal((await part(importId, 1, archive)).error, undefined);
  const otherAccount = randomUUID();
  await provisionAccounts(database.migrationUrl, [otherAccount]);
  const admin = new pg.Pool({
    connectionString: database.migrationUrl,
    statement_timeout: 4_000,
  });
  const legacy = new pg.Pool({
    connectionString: database.runtimeUrl,
    statement_timeout: 1_000,
  });
  t.after(async () => {
    await Promise.all([admin.end(), legacy.end()]);
  });
  const reserve = async (id: string, owner: string) =>
    (
      await legacy.query<{ state: string; other_disk_bytes: string }>(
        'select * from notesapp_reserve_archive_job($1, $2, 60000, 1, 2, 0)',
        [id, owner],
      )
    ).rows[0];
  const transact = content.transact.bind(content);
  t.mock.method(content, 'transact', async function <
    T,
  >(actor: Actor, scope: string, run: (tx: WorkspaceTransaction) => Promise<T>, options?: TransactOptions): Promise<T> {
    if (options?.workload !== 'changeset')
      return transact(actor, scope, run, options);
    await admin.query(
      "update archive_jobs set expires_at = clock_timestamp() + interval '1 second' where account_id = $1",
      [accountId],
    );
    return transact(
      actor,
      scope,
      async (tx) => {
        const value = await run(tx);
        await admin.query(
          'select pg_sleep(greatest(extract(epoch from expires_at - clock_timestamp()), 0)) from archive_jobs where account_id = $1',
          [accountId],
        );
        assert.equal(
          (await reserve(randomUUID(), accountId))?.state,
          'account',
        );
        const otherJob = randomUUID();
        assert.deepEqual(await reserve(otherJob, otherAccount), {
          state: 'reserved',
          other_disk_bytes: String(archive.length),
        });
        await coordination.releaseArchiveJob(otherJob);
        return value;
      },
      options,
    );
  });
  const answer = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(answer.response).status, 200);
  assert.equal(answer.data?.notes, 1);
  const next = randomUUID();
  assert.equal((await reserve(next, accountId))?.state, 'reserved');
  await coordination.releaseArchiveJob(next);
});

await test('lease loss during cleanup keeps the committed import successful', async (t) => {
  const archive = storedArchive([['cleanup-lease.md', '# Lease\n']]);
  const importId = (await start(archive.length)).data?.importId ?? '';
  assert.equal((await part(importId, 1, archive)).error, undefined);
  let leaseSignal: AbortSignal | undefined;
  t.mock.method(objects, 'read', (key: string, signal: AbortSignal) => {
    leaseSignal = signal;
    return files.read(key, signal);
  });
  t.mock.method(coordination, 'renewArchiveJob', () => Promise.resolve(false));
  t.mock.method(objects, 'abortUpload', async (key: string) => {
    t.mock.timers.tick(20_000);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(leaseSignal?.aborted, true);
    await files.abortUpload(key);
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const answer = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(answer.response).status, 200);
  assert.equal(answer.data?.notes, 1);
  const key = importKey(workspaceId, accountId, importId);
  assert.equal(await objects.size(key), null);
  assert.equal(await objects.declaredSize(key), null);
});

for (const failure of ['S3 503', 'stream reset']) {
  await test(`the same import can retry after a ${failure}`, async (t) => {
    const archive = storedArchive([[`${failure}.md`, '# Retry\n']]);
    const importId = (await start(archive.length)).data?.importId ?? '';
    const path = { workspaceId, importId };
    const key = importKey(workspaceId, accountId, importId);
    assert.equal((await part(importId, 1, archive)).error, undefined);
    t.mock.method(objects, 'read', async () => {
      if (failure === 'S3 503')
        throw new S3ServiceException({
          name: 'SlowDown',
          $fault: 'server',
          $metadata: { httpStatusCode: 503 },
        });
      return Readable.from(
        (async function* () {
          yield archive.subarray(0, 1);
          throw Object.assign(new Error('Connection reset.'), {
            code: 'ECONNRESET',
          });
        })(),
      );
    });
    const unavailable = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(unavailable.response).status, 503);
    assert.equal(
      readProperty(unavailable.error, 'code'),
      'storage_unavailable',
    );
    assert.ok(unavailable.response?.headers.has('retry-after'));
    assert.equal(await files.size(key), archive.length);
    assert.equal(await files.declaredSize(key), archive.length);
    t.mock.restoreAll();
    const retried = await completeWorkspaceImport({ headers, path });
    assert.equal(retried.data?.notes, 1);
    assert.equal(await files.size(key), null);
  });
}

for (const canVerify of [true, false]) {
  await test(`an import handles a lost commit acknowledgement with verification ${canVerify ? 'available' : 'unavailable'}`, async (t) => {
    const archive = storedArchive([
      [`ack-${String(canVerify)}.md`, '# Receipt\n'],
    ]);
    const importId = (await start(archive.length)).data?.importId ?? '';
    const path = { workspaceId, importId };
    const key = importKey(workspaceId, accountId, importId);
    assert.equal((await part(importId, 1, archive)).error, undefined);
    const original: unknown = Reflect.get(pg.Client.prototype, 'query');
    assert.ok(typeof original === 'function');
    const fenced = new WeakSet<pg.Client>();
    let lostAck = false;
    const disconnect = () =>
      Object.assign(new Error('Database connection lost.'), { code: '08006' });
    t.mock.method(
      pg.Client.prototype,
      'query',
      function (this: pg.Client, ...args: unknown[]) {
        const input = args[0];
        const sql =
          typeof input === 'string' ? input : readProperty(input, 'text');
        if (
          typeof sql === 'string' &&
          sql.includes('notesapp_hold_archive_job')
        ) {
          if (lostAck && !canVerify) throw disconnect();
          fenced.add(this);
        }
        if (
          !lostAck &&
          fenced.has(this) &&
          typeof sql === 'string' &&
          sql.endsWith('; commit')
        ) {
          const callback = args.at(-1);
          assert.ok(typeof callback === 'function');
          return Reflect.apply(original, this, [
            ...args.slice(0, -1),
            (error: unknown, result: unknown) => {
              if (error)
                return Reflect.apply(callback, undefined, [error, result]);
              lostAck = true;
              return Reflect.apply(callback, undefined, [disconnect()]);
            },
          ]);
        }
        return Reflect.apply(original, this, args);
      },
    );
    const answer = await completeWorkspaceImport({ headers, path });
    assert.equal(lostAck, true);
    if (canVerify) {
      assert.equal(responseOf(answer.response).status, 200);
      assert.equal(answer.data?.notes, 1);
      assert.equal(await files.size(key), null);
    } else {
      assert.equal(responseOf(answer.response).status, 503);
      assert.equal(readProperty(answer.error, 'code'), 'import_commit_unknown');
      assert.match(
        String(readProperty(answer.error, 'detail')),
        /could not confirm which files were saved/,
      );
      assert.equal(await files.size(key), archive.length);
    }
  });
}

await test('a scratch close error preserves the successful import result', async (t) => {
  const archive = storedArchive([['close-error.md', '# Close\n']]);
  const importId = (await start(archive.length)).data?.importId ?? '';
  const key = importKey(workspaceId, accountId, importId);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  const open = fs.open;
  let closeFailed = false;
  t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const handle = await open(...args);
    if (
      typeof args[0] === 'string' &&
      args[0].startsWith(join(storageRoot, 'tmp', 'import-'))
    ) {
      const close = handle.close.bind(handle);
      t.mock.method(handle, 'close', async () => {
        await close();
        closeFailed = true;
        throw new Error('Scratch close failed.');
      });
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    const answer = await completeWorkspaceImport({
      headers,
      path: { workspaceId, importId },
    });
    assert.equal(closeFailed, true);
    assert.equal(responseOf(answer.response).status, 200);
    assert.equal(answer.data?.notes, 1);
    assert.equal(await files.size(key), null);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

await test('a stale import cannot clean the archive after takeover', async (t) => {
  const archive = storedArchive([['room/parts.md', '# Already imported\n']]);
  const importId = (await start(archive.length)).data?.importId ?? '';
  const key = importKey(workspaceId, accountId, importId);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  const successor = randomUUID();
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  t.after(async () => {
    await coordination.releaseArchiveJob(successor);
    await admin.end();
  });
  t.mock.method(
    objects,
    'read',
    async (objectKey: string, signal?: AbortSignal) => {
      await admin.query(
        'update archive_jobs set expires_at = clock_timestamp() where account_id = $1',
        [accountId],
      );
      const reserved = await coordination.reserveArchiveJob(
        successor,
        accountId,
        60_000,
        { account: 1, installation: 2 },
        archive.length,
      );
      assert.equal(reserved.state, 'reserved');
      return files.read(objectKey, signal);
    },
  );
  const conflict = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(conflict.response).status, 409);
  assert.equal(readProperty(conflict.error, 'code'), 'path_conflict');
  assert.equal(await files.size(key), archive.length);
  assert.equal(await files.declaredSize(key), archive.length);
});

// Teardown
await server.close();
await auth.close();
await authPool.end();
await attachments.close();
await coordination.close();
await content.close();
await identity.close();
await rm(storageRoot, { recursive: true, force: true });
await database.destroy();
