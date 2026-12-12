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
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs, { mkdtemp, readdir, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import test, { type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import pg from 'pg';
import sharp from 'sharp';
import { S3ServiceException } from '@aws-sdk/client-s3';
import {
  maxFilesPerChangeset,
  type Actor,
  type TransactOptions,
  type WorkspaceTransaction,
} from '@tidynotebook/core';
import { extractAttachmentRefs } from '@tidynotebook/markdown';
import {
  abortWorkspaceImport,
  completeWorkspaceImport,
  configureClient,
  createFile,
  createWorkspace,
  deleteWorkspace,
  exportWorkspace,
  getAccount,
  getAttachmentRevision,
  getFile,
  listFiles,
  listWorkspaces,
  sendWorkspaceImportPart,
  startWorkspaceImport,
  updateFile,
} from '@tidynotebook/api-client';
import {
  archiveDiskReserveBytes,
  bootstrapOwner,
  coordinatedArchiveJobs,
  createAuth,
  createAuthPool,
  createAuthProtocol,
  createHandlers,
  createIdentityAdapter,
  createObjectCleanup,
  loadServerConfig,
  sessionAllowedBy,
} from '@tidynotebook/server';
import {
  ArchiveCommitUnknownError,
  createDocumentService,
  importKey,
  importAttemptPrefix,
  openAttachmentStore,
  openCoordination,
  openFileObjectStore,
  openIdentityStore,
  openWorkspaceStore,
  provisionAccounts,
  provisionWorkspace,
  type ObjectStore,
} from '@tidynotebook/storage-server';
import {
  createDisposableDatabase,
  memberActor,
  openSession,
} from './support/database.ts';
import { firstSave } from './support/documents.ts';
import { setupRequest, signInForSetup } from './support/session.ts';
import {
  archiveDiagnostics,
  exportCalls,
} from './support/archive-diagnostics.ts';
import { startTestServer } from './support/server.ts';
import { mockTimers } from './support/timers.ts';
import { readArchive, storedArchive } from './support/zip.ts';

function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

function readProperty(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  return Object.fromEntries(Object.entries(value))[key];
}

// Each resource registers its cleanup as it opens, so a setup that fails
// still drops the database and removes the storage directory.
await using cleanup = new AsyncDisposableStack();
const database = await createDisposableDatabase();
cleanup.defer(() => database.destroy());
const diagnostics = archiveDiagnostics(database.migrationUrl);
cleanup.defer(() => diagnostics.close());
const storageRoot = await mkdtemp(join(tmpdir(), 'tidynotebook-import-parts-'));
cleanup.defer(() => rm(storageRoot, { recursive: true, force: true }));

/** The room that the store states, which each test sets. */
let statedRoom = Number.MAX_SAFE_INTEGER;
const files = openFileObjectStore(storageRoot);
const { openLocalArchive: _openLocalArchive, ...streamingFiles } = files;
const objects: ObjectStore = {
  ...streamingFiles,
  room: () => Promise.resolve(statedRoom),
};

const identity = openIdentityStore(database.runtimeUrl);
cleanup.defer(() => identity.close());
const content = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  { poolSize: 4 },
);
cleanup.defer(() => content.close());
const attachments = openAttachmentStore(database.runtimeUrl, objects, {
  poolSize: 4,
});
cleanup.defer(() => attachments.close());
const coordination = openCoordination(database.runtimeUrl, {
  poolSize: 2,
  archiveInactivityCleanup: true,
});
cleanup.defer(() => coordination.close());
const environment: Record<string, string> = {
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
  TIDYNOTEBOOK_AUTH_SECRET: 'import-parts-test-secret-0123456789abcdef',
  TIDYNOTEBOOK_LOG_LEVEL: 'warn',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  TIDYNOTEBOOK_RATE_LIMIT_MAX: '250',
};
const config = loadServerConfig(environment);
const authPool = createAuthPool(config);
cleanup.defer(() => authPool.end());
const auth = await createAuth(
  config,
  { mail: null, sessionAllowed: sessionAllowedBy(identity) },
  authPool,
);
cleanup.defer(() => auth.close());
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
      attachments: diagnostics.calls(attachments, exportCalls),
      archiveJobs: coordinatedArchiveJobs(
        diagnostics.coordination(coordination),
      ),
    }),
  identity: adapter.resolver,
  protocols: [createAuthProtocol(config, auth.auth)],
  logStream: diagnostics.logStream,
});
cleanup.defer(() => server.close());
configureClient(server.baseUrl, undefined);

await bootstrapOwner({
  config,
  email: 'parts-owner@notes.invalid',
  name: 'PartsOwner',
  password: 'a-strong-parts-password',
});
const headers = {
  origin: 'http://127.0.0.1',
  cookie: await signInForSetup({
    email: 'parts-owner@notes.invalid',
    password: 'a-strong-parts-password',
  }),
};
const account = await setupRequest('account', () => getAccount({ headers }));
const accountId = account.data?.accountId ?? '';
if (accountId === '')
  throw new Error('Integration setup failed at account: no account ID.');
const workspaces = await setupRequest('workspaces', () =>
  listWorkspaces({ headers }),
);
const workspaceId = workspaces.data?.workspaces[0]?.workspaceId ?? '';
if (workspaceId === '')
  throw new Error('Integration setup failed at workspaces: no workspace.');

/** Starts an import of `size` bytes, and answers the generated answer. */
function start(size: number, scope = workspaceId) {
  return startWorkspaceImport({
    headers,
    path: { workspaceId: scope },
    body: { size },
  });
}

/**
 * Starts an import that the test needs, and answers its ID. A refused start
 * fails here with the archive state, not later at an empty import ID.
 */
async function startedImport(size: number, scope = workspaceId) {
  const started = await start(size, scope);
  const importId = started.data?.importId ?? '';
  assert.notEqual(
    importId,
    '',
    importId === ''
      ? await diagnostics.report('import start', {
          status: started.response?.status,
          error: started.error,
        })
      : undefined,
  );
  return importId;
}

/** Sends one part of an import. */
function part(
  importId: string,
  partNumber: number,
  bytes: Uint8Array<ArrayBuffer>,
  scope = workspaceId,
) {
  return sendWorkspaceImportPart({
    headers,
    path: { workspaceId: scope, importId, partNumber },
    body: new Blob([bytes]),
  });
}

/** The parts that the store holds for an import of the owner. */
function partsOf(importId: string) {
  return objects.listParts(importKey(workspaceId, accountId, importId));
}

async function attemptObjects(importId: string): Promise<string[]> {
  const keys: string[] = [];
  for await (const item of files.list(
    importAttemptPrefix(workspaceId, accountId, importId),
  ))
    keys.push(item.key);
  return keys.sort();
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
  const importId = await startedImport(1);
  const larger = await part(importId, 1, new Uint8Array(10));
  assert.equal(responseOf(larger.response).status, 413);
  const after = await part(importId, 2, new Uint8Array(1));
  assert.equal(responseOf(after.response).status, 400);
  assert.deepEqual(await partsOf(importId), []);
  const declared = await startedImport(10);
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
  assert.equal(await partsOf(declared), null);
  const refused = await part(declared, 1, new Uint8Array(10));
  assert.equal(responseOf(refused.response).status, 404);
});

for (const [role, writes] of [
  ['owner', true],
  ['admin', true],
  ['editor', true],
  ['viewer', false],
] as const)
  await test(`archive import and cleanup honor the ${role} role`, async () => {
    const scope = randomUUID();
    const owner = role === 'owner' ? accountId : randomUUID();
    if (owner !== accountId)
      await provisionAccounts(database.migrationUrl, [owner]);
    await provisionWorkspace(database.migrationUrl, {
      workspaceId: scope,
      name: `Archive import as ${role}`,
      members:
        owner === accountId
          ? [{ accountId, role }]
          : [
              { accountId: owner, role: 'owner' },
              { accountId, role },
            ],
    });
    const started = await start(1, scope);
    assert.equal(
      responseOf(started.response).status,
      writes ? 201 : 403,
      JSON.stringify(started.error),
    );
    const importId = started.data?.importId ?? randomUUID();
    const key = importKey(scope, accountId, importId);
    if (writes) {
      assert.ok(started.data);
      assert.equal(
        responseOf((await part(importId, 1, new Uint8Array(1), scope)).response)
          .status,
        200,
      );
    } else {
      await files.startUpload(key, 1);
      assert.equal(
        await files.writePart(key, 1, Readable.from(['x']), 1),
        true,
      );
    }
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    await cleanup();
    assert.equal((await files.listParts(key))?.length ?? 0, writes ? 1 : 0);
    if (writes) {
      const aborted = await abortWorkspaceImport({
        headers,
        path: { workspaceId: scope, importId },
      });
      assert.equal(responseOf(aborted.response).status, 200);
    }
  });

await test('an account holds one open import', async () => {
  // Review of record 0192. Each failed try of a client left up to 4 GiB of
  // parts for a day, and nothing bounded how many an account held.
  const first = await startedImport(10);
  assert.equal((await part(first, 1, new Uint8Array(10))).error, undefined);
  const second = await startedImport(10);
  assert.notEqual(second, first);
  // The second start removed the first import and its parts.
  assert.equal(await partsOf(first), null);
  const late = await part(first, 2, new Uint8Array(10));
  assert.equal(responseOf(late.response).status, 404);
  assert.deepEqual(await partsOf(second), []);
});

await test(
  'start returns its confirmed upload when the serialization connection fails on unlock',
  { timeout: 5_000 },
  async (t) => {
    const query: unknown = Reflect.get(pg.Client.prototype, 'query');
    assert.ok(typeof query === 'function');
    const disconnected = Promise.withResolvers<void>();
    let failed = false;
    t.mock.method(
      pg.Client.prototype,
      'query',
      function (this: pg.Client, ...args: unknown[]) {
        const [sql, values] = args;
        if (
          !failed &&
          sql === 'select pg_advisory_unlock(hashtext($1)::bigint)' &&
          Array.isArray(values) &&
          values[0] === `notesapp:serial:import-start:${accountId}`
        ) {
          failed = true;
          this.once('end', () => disconnected.resolve());
          const callback = args.at(-1);
          assert.ok(typeof callback === 'function');
          queueMicrotask(() => {
            Reflect.apply(callback, undefined, [
              new Error('Connection terminated unexpectedly.'),
            ]);
          });
          return undefined;
        }
        return Reflect.apply(query, this, args);
      },
    );
    const started = await start(1);
    assert.equal(
      responseOf(started.response).status,
      201,
      JSON.stringify(started.error),
    );
    assert.ok(started.data);
    assert.equal(failed, true);
    await disconnected.promise;
    const uploaded = await part(started.data.importId, 1, new Uint8Array(1));
    assert.equal(
      responseOf(uploaded.response).status,
      200,
      JSON.stringify(uploaded.error),
    );
  },
);

await test('workspace deletion clears its upload before another import starts', async (t) => {
  const created = await createWorkspace({
    headers,
    body: { name: 'Deleted import workspace' },
  });
  assert.ok(created.data);
  const scope = created.data.workspaceId;
  const archive = storedArchive([['removed.md', '# Import\n']]);
  const path = await stageArchive(archive, scope);
  const key = importKey(scope, accountId, path.importId);
  const backlog = importAttemptPrefix(workspaceId, accountId, randomUUID());
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  t.after(async () => {
    try {
      await admin.query(
        'delete from archive_import_deletes where starts_with(object_key, $1)',
        [backlog],
      );
    } finally {
      await admin.end();
    }
  });
  await admin.query(
    `insert into archive_import_deletes (workspace_id, account_id, object_key, action, due_at)
     select $1, $2, $3 || i || '.zip', 'object', clock_timestamp() - interval '1 minute'
     from generate_series(1, 16) i`,
    [workspaceId, accountId, backlog],
  );
  const deleted = await deleteWorkspace({
    headers,
    path: { workspaceId: scope },
  });
  assert.equal(responseOf(deleted.response).status, 200);
  assert.equal(
    (
      await admin.query<{ count: string }>(
        'select count(*) from archive_import_deletes where starts_with(object_key, $1)',
        [backlog],
      )
    ).rows[0]?.count,
    '16',
  );
  const due = new Date(Date.now() + 1_000);
  assert.equal(await files.listParts(key), null);
  t.mock.method(
    objects,
    'room',
    async () =>
      archiveDiskReserveBytes +
      ((await files.listParts(key)) === null ? archive.length : 0),
  );
  const next = await start(archive.length);
  assert.equal(
    responseOf(next.response).status,
    201,
    JSON.stringify(next.error),
  );
  assert.equal(await files.listParts(key), null);
  assert.equal(
    (await coordination.dueArchiveDeletes(due)).some(
      (entry) => entry.key === key,
    ),
    false,
  );
});

await test(
  'workspace deletion drains its uploads while scheduled cleanup holds the objects lock',
  { timeout: 5_000 },
  async (t) => {
    const workspace = await createWorkspace({
      headers,
      body: { name: 'Workspace with a pending upload' },
    });
    assert.ok(workspace.data);
    const scope = workspace.data.workspaceId;
    const archive = storedArchive([['removed.md', '# Import\n']]);
    const path = await stageArchive(archive, scope);
    const key = importKey(scope, accountId, path.importId);
    const observer = openCoordination(database.runtimeUrl);
    t.after(() => observer.close());
    const held = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const scheduled = observer.runExclusive('objects', async () => {
      held.resolve();
      await release.promise;
    });
    try {
      await held.promise;
      const deleted = await deleteWorkspace({
        headers,
        path: { workspaceId: scope },
      });
      assert.equal(responseOf(deleted.response).status, 200);
      assert.equal(await files.listParts(key), null);
    } finally {
      release.resolve();
      await scheduled;
    }
  },
);

await test(
  'workspace deletion releases the cleanup lock at its storage deadline',
  { timeout: 8_000 },
  async (t) => {
    const workspace = await createWorkspace({
      headers,
      body: { name: 'Stalled workspace cleanup' },
    });
    assert.ok(workspace.data);
    const scope = workspace.data.workspaceId;
    const path = await stageArchive(
      storedArchive([['stalled.md', '# Import\n']]),
      scope,
    );
    const key = importKey(scope, accountId, path.importId);
    const resume = Promise.withResolvers<void>();
    const finished = Promise.withResolvers<void>();
    const abort = objects.abortUploadSession.bind(objects);
    let signal: AbortSignal | undefined;
    t.mock.method(
      objects,
      'abortUploadSession',
      async (...args: Parameters<typeof abort>) => {
        if (args[0] !== key) return abort(...args);
        signal = args[2];
        try {
          await resume.promise;
          await abort(...args).catch(() => undefined);
        } finally {
          finished.resolve();
        }
      },
    );
    const observer = openCoordination(database.runtimeUrl);
    try {
      const deleted = await deleteWorkspace({
        headers,
        path: { workspaceId: scope },
      });
      assert.equal(responseOf(deleted.response).status, 200);
      assert.equal(signal?.aborted, true);
      assert.equal(
        await observer.runExclusive(`objects:${scope}`, async () => undefined),
        true,
      );
      assert.ok(
        (await observer.dueArchiveDeletes(new Date(), scope)).some(
          (entry) => entry.key === key,
        ),
      );
    } finally {
      resume.resolve();
      if (signal) await finished.promise;
      await observer.close();
    }
  },
);

for (const phase of ['due entries', 'acknowledgement'] as const)
  await test(
    `workspace cleanup bounds the database wait for ${phase}`,
    { timeout: 8_000 },
    async (t) => {
      const created = await createWorkspace({
        headers,
        body: { name: `Blocked archive cleanup: ${phase}` },
      });
      assert.ok(created.data);
      const scope = created.data.workspaceId;
      const path = await stageArchive(
        storedArchive([['blocked.md', '# Import\n']]),
        scope,
      );
      const key = importKey(scope, accountId, path.importId);
      const admin = await openSession(database.migrationUrl);
      const observer = openCoordination(database.runtimeUrl);
      const blocked = Promise.withResolvers<void>();
      try {
        await admin.query('begin');
        if (phase === 'due entries') {
          const due = coordination.dueArchiveDeletes.bind(coordination);
          t.mock.method(
            coordination,
            'dueArchiveDeletes',
            async (...args: Parameters<typeof due>) => {
              await admin.query(
                "select pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint)",
              );
              blocked.resolve();
              return due(...args);
            },
          );
        } else {
          const finish = coordination.finishArchiveDelete.bind(coordination);
          t.mock.method(
            coordination,
            'finishArchiveDelete',
            async (...args: Parameters<typeof finish>) => {
              await admin.query(
                'select object_key from archive_import_deletes where object_key = $1 for update',
                [key],
              );
              blocked.resolve();
              return finish(...args);
            },
          );
        }
        const deleting = deleteWorkspace({
          headers,
          path: { workspaceId: scope },
        });
        await Promise.race([
          blocked.promise,
          deleting.then(() =>
            assert.fail('The cleanup query did not reach the lock.'),
          ),
        ]);
        const deleted = await deleting;
        assert.equal(responseOf(deleted.response).status, 200);
        assert.equal(
          await observer.runExclusive(
            `objects:${scope}`,
            async () => undefined,
          ),
          true,
        );
        await admin.query('rollback');
        assert.ok(
          (await observer.dueArchiveDeletes(new Date(), scope)).some(
            (entry) => entry.key === key,
          ),
        );
      } finally {
        await admin.close();
        await observer.close();
      }
    },
  );

for (const interruption of ['claimed retirement', 'unrelated export'] as const)
  await test(`workspace deletion clears an upload during ${interruption}`, async (t) => {
    const created = await createWorkspace({
      headers,
      body: { name: `Archive cleanup: ${interruption}` },
    });
    assert.ok(created.data);
    const scope = created.data.workspaceId;
    const path = await stageArchive(
      storedArchive([['removed.md', '# Import\n']]),
      scope,
    );
    const key = importKey(scope, accountId, path.importId);
    const now = new Date();
    if (interruption === 'claimed retirement') {
      const admin = await openSession(database.migrationUrl);
      t.after(() => admin.close());
      const observedAt = new Date(now.getTime() - 27 * 60 * 60_000);
      await admin.query(
        'update archive_import_deletes set due_at = $1 where object_key = $2',
        [observedAt, key],
      );
      await admin.query(
        'update archive_import_activity_retries set attempted_at = $1, last_part_at = $1 where object_key = $2',
        [observedAt, key],
      );
      await coordination.queueExpiredArchiveIntakes(
        [{ ...path, accountId, observedAt, activityVerified: true }],
        now,
        new Date(now.getTime() - 25 * 60 * 60_000),
      );
      const entry = (await coordination.dueArchiveDeletes(now, scope)).find(
        (queued) => queued.key === key,
      );
      assert.ok(entry?.retirementObservedAt);
      assert.equal(
        await coordination.claimArchiveRetirementDelete(entry, now),
        true,
      );
      assert.equal(
        (await coordination.dueArchiveDeletes(now, scope)).some(
          (queued) => queued.key === key,
        ),
        false,
      );
    } else {
      const job = randomUUID();
      const reservation = await coordination.reserveArchiveJob(
        job,
        accountId,
        60_000,
        { account: 1, installation: 4 },
        0,
      );
      assert.equal(reservation.state, 'reserved');
      t.after(() => coordination.releaseArchiveJob(job));
    }
    const deleted = await deleteWorkspace({
      headers,
      path: { workspaceId: scope },
    });
    assert.equal(responseOf(deleted.response).status, 200);
    assert.equal(await files.listParts(key), null);
  });

await test('a start also clears an unregistered upload from a workspace erased outside the route', async (t) => {
  const created = await createWorkspace({
    headers,
    body: { name: 'Legacy import workspace' },
  });
  assert.ok(created.data);
  const scope = created.data.workspaceId;
  const key = importKey(scope, accountId, randomUUID());
  const bytes = Buffer.from('legacy part');
  await files.startUpload(key, bytes.length);
  assert.equal(
    await files.writePart(key, 1, Readable.from([bytes]), bytes.length),
    true,
  );
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  t.after(() => admin.end());
  await admin.query('select public.notesapp_erase_workspace($1)', [scope]);
  t.mock.method(
    objects,
    'room',
    async () =>
      archiveDiskReserveBytes +
      ((await files.listParts(key)) === null ? bytes.length : 0),
  );
  const opened = await start(bytes.length);
  assert.equal(
    responseOf(opened.response).status,
    201,
    JSON.stringify(opened.error),
  );
  assert.equal(await files.listParts(key), null);
});

async function uploadsOfRemovedOwner(
  t: TestContext,
  count: number,
  recorded: boolean,
): Promise<readonly string[]> {
  const ownerId = randomUUID();
  await provisionAccounts(database.migrationUrl, [ownerId]);
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  const owner = await openSession(database.runtimeUrl, ownerId);
  t.after(async () => {
    await owner.close();
    await admin.end();
  });
  const keys: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const space = randomUUID();
    await provisionWorkspace(database.migrationUrl, {
      workspaceId: space,
      name: 'Workspace of removed account',
      members: [{ accountId: ownerId, role: 'owner' }],
    });
    const key = importKey(space, ownerId, randomUUID());
    await files.startUpload(key, 1);
    assert.equal(await files.writePart(key, 1, Readable.from(['x']), 1), true);
    if (recorded) {
      await admin.query(
        `insert into public.archive_import_deletes (workspace_id, account_id, object_key, action, due_at)
         values ($1, $2, $3, 'session', clock_timestamp() + interval '24 hours')`,
        [space, ownerId, key],
      );
    }
    keys.push(key);
  }
  await owner.query('select public.notesapp_remove_account($1)', [ownerId]);
  return keys;
}

await test('a start with little disk space drains due uploads of another account', async (t) => {
  const keys = await uploadsOfRemovedOwner(t, 2, true);
  const due = await coordination.dueArchiveDeletes(new Date());
  for (const key of keys) {
    assert.ok(
      due.some((entry) => entry.key === key && entry.action === 'session'),
    );
    assert.equal((await files.listParts(key))?.length, 1);
  }
  t.mock.method(objects, 'room', async () => {
    const remaining = await Promise.all(
      keys.map((key) => files.listParts(key)),
    );
    return (
      archiveDiskReserveBytes +
      (remaining.every((parts) => parts === null) ? 1 : 0)
    );
  });
  const opened = await start(1);
  assert.equal(
    responseOf(opened.response).status,
    201,
    JSON.stringify(opened.error),
  );
  for (const key of keys) assert.equal(await files.listParts(key), null);
});

for (const removal of ['account', 'membership'] as const)
  await test(`removing an editor's ${removal} queues their intake in the surviving workspace`, async (t) => {
    const editorId = randomUUID();
    const scope = randomUUID();
    await provisionAccounts(database.migrationUrl, [editorId]);
    await provisionWorkspace(database.migrationUrl, {
      workspaceId: scope,
      name: 'Workspace with a removed editor',
      members: [
        { accountId, role: 'owner' },
        { accountId: editorId, role: 'editor' },
      ],
    });
    const key = importKey(scope, editorId, randomUUID());
    await files.startUpload(key, 1);
    assert.equal(await files.writePart(key, 1, Readable.from(['x']), 1), true);
    const admin = new pg.Pool({ connectionString: database.migrationUrl });
    const session = await openSession(
      database.runtimeUrl,
      removal === 'account' ? editorId : accountId,
    );
    t.after(async () => {
      await session.close();
      await admin.end();
    });
    await admin.query(
      `insert into public.archive_import_deletes (workspace_id, account_id, object_key, action, due_at, intake_confirmed)
     values ($1, $2, $3, 'session', clock_timestamp() + interval '24 hours', true)`,
      [scope, editorId, key],
    );
    if (removal === 'account') {
      await session.query('select public.notesapp_remove_account($1)', [
        editorId,
      ]);
    } else {
      assert.deepEqual(
        await session.query(
          'select public.notesapp_change_workspace_member($1, $2, null, false) as result',
          [scope, editorId],
        ),
        [{ result: 'ok' }],
      );
    }
    assert.equal(
      (
        await admin.query('select id from public.workspaces where id = $1', [
          scope,
        ])
      ).rowCount,
      1,
    );
    assert.ok(
      (await coordination.dueArchiveDeletes(new Date())).some(
        (entry) => entry.key === key,
      ),
    );
    t.mock.method(
      objects,
      'room',
      async () =>
        archiveDiskReserveBytes + Number((await files.listParts(key)) === null),
    );
    assert.equal(responseOf((await start(1)).response).status, 201);
    assert.equal(await files.listParts(key), null);
  });

await test('starting another import reclaims an intake after the account becomes a viewer', async (t) => {
  const ownerId = randomUUID();
  const scope = randomUUID();
  await provisionAccounts(database.migrationUrl, [ownerId]);
  await provisionWorkspace(database.migrationUrl, {
    workspaceId: scope,
    name: 'Workspace with a downgraded editor',
    members: [
      { accountId: ownerId, role: 'owner' },
      { accountId, role: 'editor' },
    ],
  });
  const path = await stageArchive(
    storedArchive([['before-downgrade.md', '# Note\n']]),
    scope,
  );
  const key = importKey(scope, accountId, path.importId);
  const owner = await openSession(database.runtimeUrl, ownerId);
  t.after(() => owner.close());
  assert.deepEqual(
    await owner.query(
      "select public.notesapp_change_workspace_member($1, $2, 'viewer', false) as result",
      [scope, accountId],
    ),
    [{ result: 'ok' }],
  );
  t.mock.method(
    objects,
    'room',
    async () =>
      archiveDiskReserveBytes + Number((await files.listParts(key)) === null),
  );
  assert.equal(responseOf((await start(1)).response).status, 201);
  assert.equal(await files.listParts(key), null);
});

function whenArchiveDeleteClaimEnds(
  t: TestContext,
  key: string,
): Promise<void> {
  const released = Promise.withResolvers<void>();
  const claim = coordination.withArchiveDeleteClaim.bind(coordination);
  t.mock.method(
    coordination,
    'withArchiveDeleteClaim',
    async (...args: Parameters<typeof claim>) => {
      try {
        return await claim(...args);
      } finally {
        if (args[0] === key) released.resolve();
      }
    },
  );
  return released.promise;
}

await test(
  'a slow delete releases the run lock but blocks another replica until it settles',
  { timeout: 12_000 },
  async (t) => {
    const [key] = await uploadsOfRemovedOwner(t, 1, true);
    assert.ok(key);
    const entered = Promise.withResolvers<AbortSignal | undefined>();
    const proceed = Promise.withResolvers<void>();
    const released = whenArchiveDeleteClaimEnds(t, key);
    const abort = objects.abortUploadSession.bind(objects);
    t.after(() => proceed.resolve());
    const deletion = t.mock.method(
      objects,
      'abortUploadSession',
      async (...args: Parameters<ObjectStore['abortUploadSession']>) => {
        if (args[0] === key) {
          entered.resolve(args[2]);
          await proceed.promise;
        }
        return abort(...args);
      },
    );
    t.mock.method(objects, 'room', () =>
      Promise.resolve(archiveDiskReserveBytes),
    );
    const runReplica = () =>
      promisify(execFile)(
        process.execPath,
        [
          '--input-type=module',
          '--eval',
          `
        import { join } from 'node:path';
        import { createObjectCleanup } from '@tidynotebook/server';
        import { openCoordination, openFileObjectStore } from '@tidynotebook/storage-server';
        const [url, root] = process.argv.slice(1);
        const jobs = openCoordination(url);
        const files = openFileObjectStore(root);
        const cleanup = createObjectCleanup(files, join(root, 'tmp'), jobs);
        try {
          const ran = await jobs.runExclusive('objects', async () => { await cleanup(); });
          if (!ran) throw new Error('The replica could not run cleanup.');
        } finally {
          await cleanup.close();
          await jobs.close();
        }
      `,
          '--',
          database.runtimeUrl,
          storageRoot,
        ],
        { timeout: 4_000 },
      );
    const opening = start(1);
    const signal = await entered.promise;
    assert.equal(responseOf((await opening).response).status, 507);
    assert.equal(signal?.aborted, true);
    assert.equal(
      await coordination.runExclusive('objects', () => Promise.resolve()),
      true,
    );
    await runReplica();
    assert.equal((await files.listParts(key))?.length, 1);
    proceed.resolve();
    await released;
    deletion.mock.restore();
    assert.equal((await files.listParts(key))?.length, 1);
    assert.ok(
      (await coordination.dueArchiveDeletes(new Date())).some(
        (entry) => entry.key === key,
      ),
    );
    await runReplica();
    assert.equal(await files.listParts(key), null);
  },
);

await test('low disk cleanup preserves an intake held by another account', async (t) => {
  const other = randomUUID();
  const scope = randomUUID();
  await provisionAccounts(database.migrationUrl, [other]);
  await provisionWorkspace(database.migrationUrl, {
    workspaceId: scope,
    name: 'Completing an archive',
    members: [{ accountId: other, role: 'owner' }],
  });
  const key = importKey(scope, other, randomUUID());
  await files.startUpload(key, 1);
  assert.equal(await files.writePart(key, 1, Readable.from(['x']), 1), true);
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  t.after(() => admin.end());
  await admin.query(
    `insert into public.archive_import_deletes (workspace_id, account_id, object_key, action, generation, due_at)
     values ($1, $2, $3, 'session', $4, clock_timestamp() - interval '1 second')`,
    [scope, other, key, randomUUID()],
  );
  const completion = randomUUID();
  const reserved = await coordination.reserveArchiveJob(
    completion,
    other,
    60_000,
    { account: 1, installation: 2 },
    1,
  );
  assert.equal(reserved.state, 'reserved');
  t.mock.method(
    objects,
    'room',
    async () =>
      archiveDiskReserveBytes + ((await files.listParts(key)) === null ? 1 : 0),
  );
  try {
    const refused = await start(1);
    assert.equal(responseOf(refused.response).status, 507);
    assert.equal((await files.listParts(key))?.length, 1);
  } finally {
    await coordination.releaseArchiveJob(completion);
  }
  const opened = await start(1);
  assert.equal(
    responseOf(opened.response).status,
    201,
    JSON.stringify(opened.error),
  );
  assert.equal(await files.listParts(key), null);
});

await test('scheduled cleanup queues unrecorded orphan and expired uploads before deleting them', async (t) => {
  const [orphan] = await uploadsOfRemovedOwner(t, 1, false);
  assert.ok(orphan);
  const expired = importKey(workspaceId, accountId, randomUUID());
  const fresh = importKey(workspaceId, accountId, randomUUID());
  for (const key of [expired, fresh]) {
    await files.startUpload(key, 1);
    assert.equal(await files.writePart(key, 1, Readable.from(['x']), 1), true);
  }
  const now = new Date();
  const inactive = new Date(now.getTime() - 26 * 60 * 60 * 1_000);
  await fs.utimes(
    join(
      storageRoot,
      'uploads',
      createHash('sha256').update(expired).digest('hex'),
      'part-00001',
    ),
    inactive,
    inactive,
  );
  assert.ok(
    !(await coordination.dueArchiveDeletes(now)).some(
      (entry) => entry.key === orphan,
    ),
  );
  t.mock.method(objects, 'listUploads', async function* (prefix: string) {
    for await (const item of files.listUploads(prefix)) {
      yield item.key === expired ? { ...item, startedAt: inactive } : item;
    }
  });
  t.mock.method(objects, 'lastUploadActivity', (key: string) =>
    key === expired ? Promise.resolve(inactive) : files.lastUploadActivity(key),
  );
  const remove = t.mock.method(
    objects,
    'abortUploadSession',
    async (key: string) => {
      if (key === orphan) throw new Error('The object store is not available.');
      await files.abortUploadSession(key, null);
    },
  );
  const cleanup = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    coordination,
  );
  const cleanupRun = await cleanup(now);
  const removed = new Set(
    remove.mock.calls
      .map((call) => call.arguments[0])
      .filter((key) => key === orphan || key === expired || key === fresh),
  );
  assert.deepEqual(
    removed,
    new Set([orphan, expired]),
    removed.size === 2 && removed.has(orphan) && removed.has(expired)
      ? undefined
      : await diagnostics.report('scheduled cleanup removals', {
          cleanupRun,
          orphan,
          expired,
          fresh,
          removed: [...removed],
        }),
  );
  assert.equal(await files.listParts(expired), null);
  assert.equal((await files.listParts(fresh))?.length, 1);
  assert.equal((await files.listParts(orphan))?.length, 1);
  const later = new Date(now.getTime() + 2 * 60 * 60 * 1_000);
  assert.ok(
    (await coordination.dueArchiveDeletes(later)).some(
      (entry) => entry.key === orphan && entry.action === 'session',
    ),
  );

  t.mock.restoreAll();
  await cleanup(later);
  assert.equal(await files.listParts(orphan), null);
  assert.equal((await files.listParts(fresh))?.length, 1);
  assert.ok(
    !(await coordination.dueArchiveDeletes(later)).some(
      (entry) => entry.key === orphan,
    ),
  );
});

await test('scheduled cleanup preserves a legacy intake with a recent part and an old marker', async () => {
  const archive = storedArchive([['recent-legacy-part.md', '# Import\n']]);
  const importId = randomUUID();
  const key = importKey(workspaceId, accountId, importId);
  await files.startUpload(key, archive.length);
  const marker = join(
    storageRoot,
    'uploads',
    createHash('sha256').update(key).digest('hex'),
    'key',
  );
  const old = new Date(Date.now() - 26 * 60 * 60 * 1_000);
  await fs.utimes(marker, old, old);
  assert.equal(
    await files.writePart(key, 1, Readable.from([archive]), archive.length),
    true,
  );
  const cleanup = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    coordination,
  );
  await cleanup();
  assert.equal((await files.listParts(key))?.length, 1);
  const completed = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(completed.response).status, 200);
});

await test('the rollout gate preserves writable inactive uploads and still removes deleted workspace uploads', async (t) => {
  const removed = await createWorkspace({
    headers,
    body: { name: 'Retired during rollout' },
  });
  assert.ok(removed.data);
  const oldPath = await stageArchive(
    storedArchive([['removed.md', '# Note\n']]),
    removed.data.workspaceId,
  );
  const oldKey = importKey(oldPath.workspaceId, accountId, oldPath.importId);
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  const disabled = openCoordination(database.runtimeUrl);
  t.after(async () => {
    await Promise.all([admin.end(), disabled.close()]);
  });
  await admin.query('select public.notesapp_erase_workspace($1)', [
    oldPath.workspaceId,
  ]);

  const key = importKey(workspaceId, accountId, randomUUID());
  const now = new Date();
  const old = new Date(now.getTime() - 27 * 60 * 60_000);
  const folder = join(
    storageRoot,
    'uploads',
    createHash('sha256').update(key).digest('hex'),
  );
  await files.startUpload(key, 1);
  assert.equal(await files.writePart(key, 1, Readable.from(['x']), 1), true);
  await fs.utimes(join(folder, 'key'), old, old);
  await fs.utimes(join(folder, 'part-00001'), old, old);
  await fs.utimes(folder, old, old);
  const off = createObjectCleanup(objects, join(storageRoot, 'tmp'), disabled);
  const on = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    coordination,
  );
  try {
    await off(now);
    assert.equal((await files.listParts(key))?.length, 1);
    assert.equal(await files.listParts(oldKey), null);
    await on(now);
    assert.equal(await files.listParts(key), null);
  } finally {
    await Promise.all([off.close(), on.close()]);
  }
});

await test(
  'scheduled cleanup reclaims an expired intake after a slow activity read',
  { timeout: 8_000 },
  async (t) => {
    const key = importKey(workspaceId, accountId, randomUUID());
    await files.startUpload(key, 1);
    assert.equal(await files.writePart(key, 1, Readable.from(['x']), 1), true);
    const marker = join(
      storageRoot,
      'uploads',
      createHash('sha256').update(key).digest('hex'),
      'key',
    );
    const old = new Date(Date.now() - 26 * 60 * 60 * 1_000);
    await fs.utimes(marker, old, old);
    await fs.utimes(join(dirname(marker), 'part-00001'), old, old);
    await fs.utimes(dirname(marker), old, old);
    const activity = t.mock.method(
      objects,
      'lastUploadActivity',
      async (entry: string, signal?: AbortSignal) => {
        if (entry === key) await delay(2_100, undefined, { signal });
        return files.lastUploadActivity(entry, signal);
      },
    );
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    await cleanup();
    assert.ok(
      activity.mock.calls.some(({ arguments: [entry] }) => entry === key),
    );
    assert.equal(await files.listParts(key), null);
  },
);

await test(
  'a delayed activity result reaches the outbox after the scan returns',
  { timeout: 8_000 },
  async (t) => {
    const importId = randomUUID();
    const key = importKey(workspaceId, accountId, importId);
    await files.startUpload(key, 1);
    assert.equal(await files.writePart(key, 1, Readable.from(['x']), 1), true);
    const marker = join(
      storageRoot,
      'uploads',
      createHash('sha256').update(key).digest('hex'),
      'key',
    );
    const now = new Date();
    const old = new Date(now.getTime() - 26 * 60 * 60_000);
    await fs.utimes(marker, old, old);
    await fs.utimes(join(dirname(marker), 'part-00001'), old, old);
    await fs.utimes(dirname(marker), old, old);
    const checking = Promise.withResolvers<void>();
    const finished = Promise.withResolvers<Date>();
    const queued = Promise.withResolvers<void>();
    const elapsed = new AbortController();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    t.mock.method(AbortSignal, 'timeout', (ms: number) =>
      ms === 10_000 ? elapsed.signal : timeout(ms),
    );
    t.mock.method(objects, 'lastUploadActivity', async (entry: string) => {
      if (entry !== key) return files.lastUploadActivity(entry);
      checking.resolve();
      return finished.promise;
    });
    const queue = coordination.queueExpiredArchiveIntakes.bind(coordination);
    t.mock.method(
      coordination,
      'queueExpiredArchiveIntakes',
      async (...args: Parameters<typeof queue>) => {
        const checks = await queue(...args);
        if (
          args[0].some(
            (intake) => intake.importId === importId && intake.activityVerified,
          )
        )
          queued.resolve();
        return checks;
      },
    );
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    const first = cleanup(now);
    try {
      await checking.promise;
      elapsed.abort();
      await first;
      assert.equal((await files.listParts(key))?.length, 1);
    } finally {
      finished.resolve(old);
    }
    await queued.promise;
    const later = new Date(now.getTime() + 60 * 60_000);
    assert.ok(
      (await coordination.dueArchiveDeletes(later)).some(
        (entry) => entry.key === key,
      ),
    );
    const nextReplica = createObjectCleanup(
      files,
      join(storageRoot, 'tmp'),
      coordination,
    );
    await nextReplica(later);
    assert.equal(await files.listParts(key), null);
  },
);

await test(
  'a stalled activity read leaves other uploads free to progress and waits for a successful check',
  { timeout: 8_000 },
  async (t) => {
    const now = new Date();
    const old = new Date(now.getTime() - 26 * 60 * 60_000);
    const stalled = importKey(workspaceId, accountId, randomUUID());
    const healthy = importKey(workspaceId, accountId, randomUUID());
    for (const key of [stalled, healthy]) {
      await files.startUpload(key, 1);
      assert.equal(
        await files.writePart(key, 1, Readable.from(['x']), 1),
        true,
      );
    }
    t.mock.method(objects, 'listUploads', async function* (prefix: string) {
      for (const key of [stalled, healthy]) {
        if (key.startsWith(prefix) && (await files.declaredSize(key)) !== null)
          yield { key, startedAt: old };
      }
    });
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    t.mock.method(AbortSignal, 'timeout', (ms: number) =>
      timeout(ms === 30_000 ? 50 : ms),
    );
    let active: AbortSignal | undefined;
    let progressWhileStalled = false;
    const activity = t.mock.method(
      objects,
      'lastUploadActivity',
      async (key: string, signal?: AbortSignal) => {
        if (key === healthy) {
          progressWhileStalled = active !== undefined && !active.aborted;
          return old;
        }
        assert.ok(signal);
        active = signal;
        return delay(60_000, old, { signal });
      },
    );
    const parts = t.mock.method(
      objects,
      'lastUploadPartActivity',
      async (key: string) => (key === healthy ? old : now),
    );
    for (let hour = 0; hour < 3; hour += 1) {
      const replica = createObjectCleanup(
        objects,
        join(storageRoot, 'tmp'),
        coordination,
      );
      try {
        await replica(new Date(now.getTime() + hour * 60 * 60_000));
        assert.equal(await files.listParts(healthy), null);
        assert.equal((await files.listParts(stalled))?.length, 1);
      } finally {
        await replica.close();
      }
    }
    assert.equal(progressWhileStalled, true);
    assert.equal(
      activity.mock.calls.filter(({ arguments: [key] }) => key === stalled)
        .length,
      3,
    );
    assert.equal(
      parts.mock.calls.filter(({ arguments: [key] }) => key === stalled).length,
      1,
    );
    activity.mock.restore();
    t.mock.method(objects, 'lastUploadActivity', async () => old);
    const replica = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    try {
      await replica(new Date(now.getTime() + 3 * 60 * 60_000));
      assert.equal((await files.listParts(stalled))?.length, 1);
      await replica(new Date(now.getTime() + 26 * 60 * 60_000));
      assert.equal(await files.listParts(stalled), null);
    } finally {
      await replica.close();
    }
  },
);

await test(
  'after three failed activity reads cleanup checks the newest stored part',
  { timeout: 8_000 },
  async (t) => {
    const now = new Date();
    const hour = 60 * 60_000;
    const old = new Date(now.getTime() - 28 * hour);
    const [stale, recent, retry] = Array.from({ length: 3 }, () =>
      importKey(workspaceId, accountId, randomUUID()),
    );
    assert.ok(stale && recent && retry);
    for (const key of [stale, recent, retry]) {
      await files.startUpload(key, 2);
      assert.equal(
        await files.writePart(key, 1, Readable.from(['a']), 1),
        true,
      );
      assert.equal(
        await files.writePart(key, 2, Readable.from(['b']), 1),
        true,
      );
      const folder = join(
        storageRoot,
        'uploads',
        createHash('sha256').update(key).digest('hex'),
      );
      await fs.utimes(join(folder, 'key'), old, old);
      await fs.utimes(join(folder, 'part-00001'), old, old);
      if (key !== recent) await fs.utimes(join(folder, 'part-00002'), old, old);
    }
    t.mock.method(
      objects,
      'listUploads',
      async function* (prefix: string, signal?: AbortSignal) {
        for await (const upload of files.listUploads(prefix, signal))
          if ([stale, recent, retry].includes(upload.key)) yield upload;
      },
    );
    const activity = t.mock.method(objects, 'lastUploadActivity', async () => {
      throw new Error('Activity read failed.');
    });
    let failListing = true;
    const partActivity = t.mock.method(
      objects,
      'lastUploadPartActivity',
      async (key: string, signal: AbortSignal) => {
        if (key === retry && failListing)
          throw new Error('Part listing failed.');
        return files.lastUploadPartActivity(key, signal);
      },
    );
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    try {
      const sweeps: unknown[] = [];
      for (let sweep = 0; sweep < 2; sweep += 1)
        sweeps.push(await cleanup(new Date(now.getTime() + sweep * hour)));
      assert.equal((await files.listParts(stale))?.length, 2);
      sweeps.push(await cleanup(new Date(now.getTime() + 2 * hour)));
      const staleParts = await files.listParts(stale);
      const named = (key: unknown) =>
        key === stale
          ? 'stale'
          : key === recent
            ? 'recent'
            : key === retry
              ? 'retry'
              : 'other';
      assert.equal(
        staleParts,
        null,
        staleParts === null
          ? undefined
          : await diagnostics.report('stale upload cleanup', {
              sweeps,
              staleParts: staleParts.length,
              activityCalls: activity.mock.calls.map((call) =>
                named(call.arguments[0]),
              ),
              partActivityCalls: partActivity.mock.calls.map((call) => ({
                key: named(call.arguments[0]),
                failed: call.error !== undefined,
              })),
            }),
      );
      assert.equal((await files.listParts(recent))?.length, 2);
      assert.equal((await files.listParts(retry))?.length, 2);
      failListing = false;
      await cleanup(new Date(now.getTime() + 3 * hour));
      assert.equal(await files.listParts(retry), null);
    } finally {
      await cleanup.close();
    }
  },
);

await test(
  'cleanup preserves a part written after its storage observation',
  { timeout: 8_000 },
  async (t) => {
    const importId = randomUUID();
    const key = importKey(workspaceId, accountId, importId);
    await files.startUpload(key, 1);
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const now = new Date();
    const old = new Date(now.getTime() - 26 * 60 * 60_000);
    t.mock.method(objects, 'listUploads', async function* (prefix: string) {
      if (key.startsWith(prefix)) yield { key, startedAt: old };
    });
    t.mock.method(objects, 'lastUploadActivity', async () => {
      started.resolve();
      await finish.promise;
      return old;
    });
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    const pass = cleanup(now);
    try {
      await started.promise;
      assert.equal(
        responseOf((await part(importId, 1, new Uint8Array(1))).response)
          .status,
        200,
      );
      finish.resolve();
      await pass;
      assert.equal((await files.listParts(key))?.length, 1);
    } finally {
      finish.resolve();
      await cleanup.close();
    }
  },
);

await test('a newer good activity read orders out older failures', async (t) => {
  const importId = randomUUID();
  const key = importKey(workspaceId, accountId, importId);
  const hour = 60 * 60_000;
  const now = Date.now();
  const old = new Date(now - 26 * hour);
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  t.after(() => admin.end());
  const consider = (offset: number, failed: boolean) =>
    coordination.queueExpiredArchiveIntakes(
      [
        {
          workspaceId,
          accountId,
          importId,
          observedAt: failed ? old : new Date(now),
          ...(failed ? { activityReadFailed: true } : {}),
        },
      ],
      new Date(now + offset * hour),
      new Date(now + (offset - 25) * hour),
    );
  await consider(0, false);
  await consider(-1, true);
  for (const offset of [26, 27]) await consider(offset, true);
  const { rows } = await admin.query(
    'select attempts from archive_import_activity_retries where object_key = $1',
    [key],
  );
  assert.deepEqual(rows, [{ attempts: 2 }]);
  assert.ok(
    !(await coordination.dueArchiveDeletes(new Date(now + 27 * hour))).some(
      (entry) => entry.key === key,
    ),
  );
});

await test('the sweep rechecks parts published by an older server after the activity probe', async (t) => {
  const importId = randomUUID();
  const key = importKey(workspaceId, accountId, importId);
  const now = new Date();
  const old = new Date(now.getTime() - 27 * 60 * 60_000);
  const folder = join(
    storageRoot,
    'uploads',
    createHash('sha256').update(key).digest('hex'),
  );
  await files.startUpload(key, 1);
  await fs.utimes(join(folder, 'key'), old, old);
  await fs.utimes(folder, old, old);
  const queue = coordination.queueExpiredArchiveIntakes.bind(coordination);
  let wrote = false;
  t.mock.method(
    coordination,
    'queueExpiredArchiveIntakes',
    async (...args: Parameters<typeof queue>) => {
      if (!wrote && args[0].some((intake) => intake.importId === importId)) {
        wrote = true;
        assert.equal(
          await files.writePart(key, 1, Readable.from(['x']), 1),
          true,
        );
      }
      return queue(...args);
    },
  );
  const cleanup = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    coordination,
  );
  try {
    await cleanup(now);
    assert.equal(wrote, true);
    assert.equal((await files.listParts(key))?.length, 1);
  } finally {
    await cleanup.close();
    await files.abortUpload(key);
  }
});

await test(
  'a timed-out retirement delete keeps its claim while the storage call runs',
  { timeout: 8_000 },
  async (t) => {
    const importId = randomUUID();
    const key = importKey(workspaceId, accountId, importId);
    const now = new Date();
    const old = new Date(now.getTime() - 26 * 60 * 60_000);
    await files.startUpload(key, 1);
    await coordination.queueExpiredArchiveIntakes(
      [
        {
          workspaceId,
          accountId,
          importId,
          observedAt: old,
          activityVerified: true,
        },
      ],
      now,
      new Date(now.getTime() - 25 * 60 * 60_000),
    );
    const stale = (await coordination.dueArchiveDeletes(now)).find(
      (entry) => entry.key === key,
    );
    assert.ok(stale?.retirementObservedAt);
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const released = whenArchiveDeleteClaimEnds(t, key);
    let deletes = 0;
    t.mock.method(
      objects,
      'abortUploadSession',
      async (entry: string, session: string | null) => {
        if (entry !== key) return files.abortUploadSession(entry, session);
        deletes += 1;
        started.resolve();
        await resume.promise;
        await files.abortUploadSession(entry, session);
      },
    );
    const budget = new AbortController();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    let firstBudget = true;
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
      if (ms !== 60_000 || !firstBudget) return timeout(ms);
      firstBudget = false;
      return budget.signal;
    });
    const observer = openCoordination(database.runtimeUrl);
    const scratch = join(storageRoot, 'tmp');
    const cleanup = createObjectCleanup(objects, scratch, coordination);
    const retry = createObjectCleanup(objects, scratch, observer);
    const first = cleanup(now);
    t.after(async () => {
      await cleanup.close();
      await retry.close();
      await observer.close();
    });
    try {
      await Promise.race([
        started.promise,
        first.then(() => assert.fail('The claimed delete did not start.')),
      ]);
      assert.equal(
        await files.writePart(key, 1, Readable.from(['x']), 1),
        true,
      );
      budget.abort();
      await first;
      assert.equal(
        (await observer.dueArchiveDeletes(now)).some(
          (entry) => entry.key === key,
        ),
        false,
      );
      const later = new Date(now.getTime() + 2 * 60 * 60_000);
      assert.ok(
        (await observer.dueArchiveDeletes(later)).some(
          (entry) => entry.key === key && entry.retirementDeleteStarted,
        ),
      );
      await retry(later);
      assert.equal(deletes, 1);
      assert.equal(
        await observer.preserveArchiveIntake(stale, new Date()),
        false,
      );
      assert.equal((await files.listParts(key))?.length, 1);
      resume.resolve();
      await released;
      await retry(later);
      assert.equal(await files.listParts(key), null);
      const admin = await openSession(database.migrationUrl);
      try {
        const result = await admin.query(
          'select action from archive_import_deletes where object_key = $1',
          [key],
        );
        assert.deepEqual(result, []);
      } finally {
        await admin.close();
      }
    } finally {
      budget.abort();
      resume.resolve();
      await first;
    }
  },
);

for (const recorded of [false, true])
  await test(`the outbox keeps a legacy part written after retirement when the intake is ${recorded ? 'recorded' : 'unrecorded'}`, async (t) => {
    const importId = randomUUID();
    const key = importKey(workspaceId, accountId, importId);
    const now = new Date();
    const old = new Date(now.getTime() - 27 * 60 * 60_000);
    const archive = storedArchive([
      [`legacy-late-${String(recorded)}.md`, '# Import\n'],
    ]);
    const folder = join(
      storageRoot,
      'uploads',
      createHash('sha256').update(key).digest('hex'),
    );
    const admin = new pg.Pool({ connectionString: database.migrationUrl });
    const legacy = await openSession(database.runtimeUrl, accountId);
    t.after(async () => {
      await Promise.all([admin.end(), legacy.close()]);
    });
    await files.startUpload(key, archive.length);
    await fs.utimes(join(folder, 'key'), old, old);
    await fs.utimes(folder, old, old);
    if (recorded)
      await admin.query(
        `insert into public.archive_import_uploads (workspace_id, account_id, import_id, parts)
         values ($1, $2, $3, '[]')`,
        [workspaceId, accountId, importId],
      );
    const status = () =>
      admin.query<{ closed: boolean; parts: unknown }>(
        'select closed, parts from public.archive_import_uploads where workspace_id = $1 and account_id = $2 and import_id = $3',
        [workspaceId, accountId, importId],
      );
    const due = coordination.dueArchiveDeletes.bind(coordination);
    let wrote = false;
    t.mock.method(
      coordination,
      'dueArchiveDeletes',
      async (...args: Parameters<typeof due>) => {
        const entries = await due(...args);
        if (
          !wrote &&
          entries.some(
            (entry) => entry.key === key && entry.retirementObservedAt,
          )
        ) {
          assert.equal((await status()).rows[0]?.closed, true);
          assert.ok(
            !(
              await legacy.query<{ object_key: string }>(
                'select object_key from notesapp_due_archive_import_deletes($1)',
                [args[0]],
              )
            ).some((entry) => entry.object_key === key),
          );
          assert.equal(
            await files.writePart(
              key,
              1,
              Readable.from([archive]),
              archive.length,
            ),
            true,
          );
          wrote = true;
        }
        return entries;
      },
    );
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    try {
      await cleanup(now);
      assert.equal(wrote, true);
      assert.equal((await files.listParts(key))?.length, 1);
      if (recorded)
        assert.deepEqual((await status()).rows, [{ closed: false, parts: [] }]);
      else {
        assert.deepEqual((await status()).rows, []);
        const imported = await completeWorkspaceImport({
          headers,
          path: { workspaceId, importId },
        });
        assert.equal(
          responseOf(imported.response).status,
          200,
          JSON.stringify(imported.error),
        );
      }
    } finally {
      await cleanup.close();
      await files.abortUpload(key);
    }
  });

await test('temporary part storage failure allows the same part to be sent again', async (t) => {
  const archive = storedArchive([['part-retry.md', '# Contents\n']]);
  const upload = await start(archive.length);
  assert.ok(upload.data, JSON.stringify(upload.error));
  const { importId } = upload.data;
  const write = t.mock.method(objects, 'writePart', async () => {
    throw Object.assign(new Error('Storage busy.'), { code: 'EAGAIN' });
  });
  const refused = await part(importId, 1, archive);
  assert.equal(responseOf(refused.response).status, 503);
  assert.ok(refused.response?.headers.has('retry-after'));
  assert.equal(readProperty(refused.error, 'code'), 'storage_unavailable');
  assert.deepEqual(await partsOf(importId), []);
  write.mock.restore();
  assert.equal(
    responseOf((await part(importId, 1, archive)).response).status,
    200,
  );
});

await test('a temporary storage room error is a retryable import part response', async (t) => {
  const started = await start(1);
  assert.ok(started.data, JSON.stringify(started.error));
  const { importId } = started.data;
  const room = t.mock.method(objects, 'room', async () => {
    throw Object.assign(new Error('Storage room lookup timed out.'), {
      code: 'ETIMEDOUT',
    });
  });
  const refused = await part(importId, 1, new Uint8Array(1));
  assert.equal(responseOf(refused.response).status, 503);
  assert.equal(readProperty(refused.error, 'code'), 'storage_unavailable');
  assert.ok(refused.response?.headers.has('retry-after'));
  room.mock.restore();
  assert.equal(
    responseOf((await part(importId, 1, new Uint8Array(1))).response).status,
    200,
  );
});

await test('a closed upload refuses parts even when its storage cleanup failed', async (t) => {
  const archive = storedArchive([['closed-upload.md', '# Import\n']]);
  const path = await stageArchive(archive);
  const key = importKey(path.workspaceId, accountId, path.importId);
  t.mock.method(objects, 'abortUpload', () => {
    throw new S3ServiceException({
      name: 'SlowDown',
      $fault: 'server',
      $metadata: { httpStatusCode: 503 },
    });
  });
  const aborted = await abortWorkspaceImport({ headers, path });
  assert.equal(responseOf(aborted.response).status, 503);
  assert.equal((await files.listParts(key))?.length, 1);
  t.mock.restoreAll();
  const write = t.mock.method(objects, 'writePart');
  const refused = await part(path.importId, 1, archive);
  assert.equal(responseOf(refused.response).status, 404);
  assert.equal(write.mock.callCount(), 0);
  const completion = await completeWorkspaceImport({ headers, path });
  assert.equal(responseOf(completion.response).status, 404);
});

await test('a cancel closes and queues the intake before its storage lookup', async (t) => {
  const archive = storedArchive([['cancel-lookup.md', '# Cancel\n']]);
  const path = await stageArchive(archive);
  const key = importKey(path.workspaceId, accountId, path.importId);
  const rollout = openCoordination(database.runtimeUrl);
  const cleanup = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    rollout,
  );
  t.after(async () => {
    await cleanup.close();
    await rollout.close();
  });
  const lookup = t.mock.method(objects, 'declaredSize', async () => {
    throw Object.assign(new Error('The marker lookup timed out.'), {
      code: 'ETIMEDOUT',
    });
  });
  try {
    const aborted = await abortWorkspaceImport({ headers, path });
    assert.equal(responseOf(aborted.response).status, 503);
    assert.equal(readProperty(aborted.error, 'code'), 'storage_unavailable');
    assert.equal(readProperty(aborted.error, 'reason'), 'import_closed');
    assert.ok(aborted.response?.headers.has('retry-after'));
  } finally {
    lookup.mock.restore();
  }
  assert.equal((await files.listParts(key))?.length, 1);
  assert.equal(
    responseOf((await part(path.importId, 1, archive)).response).status,
    404,
  );
  await cleanup(new Date(Date.now() + 2 * 60 * 60_000));
  assert.equal(await files.listParts(key), null);
});

await test(
  'workspace deletion leaves a session alone while another replica cancels it',
  { timeout: 8_000 },
  async (t) => {
    const opened = await createWorkspace({
      headers,
      body: { name: 'Cancel overlap' },
    });
    assert.ok(opened.data);
    const scope = opened.data.workspaceId;
    const path = await stageArchive(
      storedArchive([['overlap.md', '# Cancel\n']]),
      scope,
    );
    const key = importKey(scope, accountId, path.importId);
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const abort = objects.abortUpload.bind(objects);
    const abortSession = objects.abortUploadSession.bind(objects);
    const replica = openCoordination(database.runtimeUrl);
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      replica,
    );
    let overlap = false;
    t.mock.method(
      objects,
      'abortUpload',
      async (target: string, signal?: AbortSignal) => {
        if (target === key) {
          entered.resolve();
          await resume.promise;
        }
        await abort(target, signal);
      },
    );
    t.mock.method(
      objects,
      'abortUploadSession',
      async (...args: Parameters<typeof abortSession>) => {
        if (args[0] === key) overlap = true;
        await abortSession(...args);
      },
    );
    const cancelled = abortWorkspaceImport({ headers, path });
    try {
      await Promise.race([
        entered.promise,
        cancelled.then(() => assert.fail('The storage abort did not start.')),
      ]);
      const removed = await deleteWorkspace({
        headers,
        path: { workspaceId: scope },
      });
      assert.equal(responseOf(removed.response).status, 200);
      await cleanup();
      assert.equal(overlap, false);
      assert.equal((await files.listParts(key))?.length, 1);
    } finally {
      resume.resolve();
      await cancelled;
      await cleanup.close();
      await replica.close();
    }
    assert.equal(await files.listParts(key), null);
  },
);

await test('starting an import preserves the ZIP of a completion in progress', async (t) => {
  const archive = storedArchive([['start-while-completing.md', '# Import\n']]);
  const path = await stageArchive(archive);
  const reading = Promise.withResolvers<string>();
  const proceed = Promise.withResolvers<void>();
  const read = objects.read.bind(objects);
  t.mock.method(objects, 'read', async (key: string, signal?: AbortSignal) => {
    reading.resolve(key);
    await proceed.promise;
    return read(key, signal);
  });
  const completing = completeWorkspaceImport({
    headers,
    path,
    signal: AbortSignal.timeout(5_000),
  });
  try {
    const attempt = await Promise.race([
      reading.promise,
      completing.then(() => {
        throw new Error('The import ended before it read the ZIP.');
      }),
    ]);
    const refused = await start(100);
    assert.equal(responseOf(refused.response).status, 429);
    assert.equal(readProperty(refused.error, 'code'), 'archive_job_running');
    assert.ok(refused.response?.headers.has('retry-after'));
    assert.equal(await files.size(attempt), archive.length);
    assert.equal(
      await files.declaredSize(
        importKey(workspaceId, accountId, path.importId),
      ),
      archive.length,
    );
  } finally {
    proceed.resolve();
    await completing.catch(() => undefined);
  }
  assert.equal(responseOf((await completing).response).status, 200);
  assert.equal(responseOf((await start(100)).response).status, 201);
});

await test('a client that fails removes its import', async () => {
  // Review of record 0192. The client had no way to give back the room of
  // an import that failed, so the parts waited for the daily cleanup.
  const importId = await startedImport(10);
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

for (const operation of ['start', 'abort'] as const) {
  await test(
    `a slow import ${operation} keeps its reservation during storage work`,
    { timeout: 8_000 },
    async (t) => {
      const path =
        operation === 'abort'
          ? await stageArchive(storedArchive([['slow-abort.md', '# Import\n']]))
          : undefined;
      const atStorage = Promise.withResolvers<void>();
      const proceed = Promise.withResolvers<void>();
      const renewed = Promise.withResolvers<number>();
      const query: unknown = Reflect.get(pg.Client.prototype, 'query');
      assert.ok(typeof query === 'function');
      let fenced: number | undefined;
      t.mock.method(
        pg.Client.prototype,
        'query',
        function (this: pg.Client, ...args: unknown[]) {
          const sql = args[0];
          const pid = readProperty(this, 'processID');
          assert.ok(typeof pid === 'number');
          if (
            typeof sql === 'string' &&
            sql.includes('notesapp_hold_archive_job')
          )
            fenced = pid;
          if (
            typeof sql !== 'string' ||
            !sql.includes('notesapp_renew_archive_job')
          )
            return Reflect.apply(query, this, args);
          const callback = args.at(-1);
          assert.ok(typeof callback === 'function');
          return Reflect.apply(query, this, [
            ...args.slice(0, -1),
            (error: unknown, result: unknown) => {
              if (!error) renewed.resolve(pid);
              return Reflect.apply(callback, undefined, [error, result]);
            },
          ]);
        },
      );
      async function waitAtStorage(): Promise<void> {
        atStorage.resolve();
        await proceed.promise;
      }
      if (operation === 'start') {
        t.mock.method(
          objects,
          'startUpload',
          async (key: string, size: number) => {
            await waitAtStorage();
            await files.startUpload(key, size);
          },
        );
      } else {
        t.mock.method(objects, 'abortUpload', async (key: string) => {
          await waitAtStorage();
          await files.abortUpload(key);
        });
      }
      mockTimers(t, ['setTimeout']);
      const pending =
        path === undefined
          ? start(10)
          : abortWorkspaceImport({ headers, path });
      try {
        await Promise.race([
          atStorage.promise,
          pending.then(() =>
            assert.fail('The import request ended before reaching storage.'),
          ),
        ]);
        assert.ok(fenced);
        if (operation === 'abort') {
          const admin = await openSession(database.migrationUrl);
          try {
            const [connection] = await admin.query<{ idle: boolean }>(
              'select xact_start is null as idle from pg_stat_activity where pid = $1',
              [fenced],
            );
            assert.equal(connection?.idle, true);
          } finally {
            await admin.close();
          }
        }
        t.mock.timers.tick(20_000);
        const renewedPid = await renewed.promise;
        if (operation === 'start') assert.equal(renewedPid, fenced);
      } finally {
        proceed.resolve();
        await pending.catch(() => undefined);
        t.mock.timers.reset();
      }
      assert.equal(
        responseOf((await pending).response).status,
        path === undefined ? 201 : 200,
      );
    },
  );
}

await test(
  'a rolled-back renewal leaves the original lease expiry in effect',
  { timeout: 8_000 },
  async (t) => {
    const renewed = Promise.withResolvers<boolean>();
    const withFence = coordination.withArchiveJobFence.bind(coordination);
    t.mock.method(
      coordination,
      'withArchiveJobFence',
      (
        fence: Parameters<typeof withFence>[0],
        account: string,
        run: Parameters<typeof withFence>[2],
      ) =>
        withFence(fence, account, (connection) =>
          run({
            ...connection,
            async renew(ttlMs) {
              const success = await connection.renew(ttlMs);
              renewed.resolve(success);
              return success;
            },
          }),
        ),
    );
    let now = Math.floor(performance.now());
    t.mock.method(performance, 'now', () => now);
    mockTimers(t, ['setTimeout']);
    const lease = await coordinatedArchiveJobs(coordination).reserve(
      accountId,
      0,
    );
    try {
      await assert.rejects(
        lease.withFence(async () => {
          now += 21_000;
          t.mock.timers.tick(21_000);
          assert.equal(await renewed.promise, true);
          throw new Error('The fenced operation failed.');
        }),
        /The fenced operation failed/,
      );
      now += 40_000;
      assert.throws(() => lease.assertHeld());
      assert.equal(lease.signal.aborted, true);
    } finally {
      t.mock.timers.reset();
      await lease.release();
    }
  },
);

await test(
  'the outbox removes an upload created after its start lost the lease',
  { timeout: 8_000 },
  async (t) => {
    const atStorage = Promise.withResolvers<string>();
    const proceed = Promise.withResolvers<void>();
    t.mock.method(objects, 'startUpload', async (key: string, size: number) => {
      atStorage.resolve(key);
      await proceed.promise;
      await files.startUpload(key, size);
    });
    t.mock.method(objects, 'abortUploadSession', () => {
      throw new Error('The immediate delete failed.');
    });
    mockTimers(t, ['setTimeout']);
    const pending = start(10);
    let key: string;
    try {
      key = await Promise.race([
        atStorage.promise,
        pending.then(() =>
          assert.fail('The import start ended before reaching storage.'),
        ),
      ]);
      t.mock.timers.tick(60_000);
    } finally {
      proceed.resolve();
      await pending.catch(() => undefined);
      t.mock.timers.reset();
    }
    const answer = await pending;
    assert.equal(responseOf(answer.response).status, 503);
    assert.equal(readProperty(answer.error, 'code'), 'storage_unavailable');
    assert.equal(await files.declaredSize(key), 10);
    t.mock.restoreAll();
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    await cleanup(new Date(Date.now() + 2 * 60 * 60 * 1_000));
    assert.equal(await files.declaredSize(key), null);
  },
);

for (const renewal of ['fails', 'appears to succeed'] as const) {
  await test(
    `start keeps its cleanup entry when the transaction rolls back and renewal ${renewal}`,
    { timeout: 8_000 },
    async (t) => {
      const opened = Promise.withResolvers<string>();
      const finishStart = Promise.withResolvers<void>();
      const failedRenewal = Promise.withResolvers<void>();
      const query: unknown = Reflect.get(pg.Client.prototype, 'query');
      assert.ok(typeof query === 'function');
      t.mock.method(
        objects,
        'startUpload',
        async (key: string, size: number) => {
          await files.startUpload(key, size);
          opened.resolve(key);
          await finishStart.promise;
        },
      );
      t.mock.method(
        pg.Client.prototype,
        'query',
        function (this: pg.Client, ...args: unknown[]) {
          const [sql] = args;
          if (typeof sql !== 'string') return Reflect.apply(query, this, args);
          if (sql.includes('notesapp_renew_archive_job')) {
            const callback = args.at(-1);
            assert.ok(typeof callback === 'function');
            return Reflect.apply(query, this, [
              'select 1 / 0',
              (error: unknown, result: unknown) => {
                assert.ok(error instanceof Error);
                failedRenewal.resolve();
                if (renewal === 'appears to succeed')
                  return Reflect.apply(callback, undefined, [
                    null,
                    { rows: [{ renewed: true }] },
                  ]);
                return Reflect.apply(callback, undefined, [error, result]);
              },
            ]);
          }
          return Reflect.apply(query, this, args);
        },
      );
      t.mock.method(objects, 'abortUploadSession', () => {
        throw new Error('The immediate delete failed.');
      });
      mockTimers(t, ['setTimeout']);
      const pending = start(10);
      let key: string;
      try {
        key = await Promise.race([
          opened.promise,
          pending.then(() =>
            assert.fail('The import start ended before opening the upload.'),
          ),
        ]);
        t.mock.timers.tick(20_000);
        await failedRenewal.promise;
      } finally {
        finishStart.resolve();
        await pending.catch(() => undefined);
        t.mock.timers.reset();
      }
      const answer = await pending;
      assert.equal(responseOf(answer.response).status, 503);
      assert.equal(readProperty(answer.error, 'code'), 'storage_unavailable');
      assert.ok(answer.response?.headers.has('retry-after'));
      assert.equal(await files.declaredSize(key), 10);
      t.mock.restoreAll();
      const due = new Date(Date.now() + 2 * 60 * 60 * 1_000);
      assert.ok(
        (await coordination.dueArchiveDeletes(due)).some(
          (entry) => entry.key === key,
        ),
      );
      const cleanup = createObjectCleanup(
        objects,
        join(storageRoot, 'tmp'),
        coordination,
      );
      await cleanup(due);
      assert.equal(await files.declaredSize(key), null);
    },
  );
}

await test('an abort must hold the database fence before deleting the upload', async (t) => {
  const archive = storedArchive([['fenced-abort.md', '# Import\n']]);
  const path = await stageArchive(archive);
  const reserve = coordination.reserveArchiveJob.bind(coordination);
  t.mock.method(
    coordination,
    'reserveArchiveJob',
    async (...args: Parameters<typeof reserve>) => {
      const reserved = await reserve(...args);
      await coordination.releaseArchiveJob(args[0]);
      return reserved;
    },
  );
  const refused = await abortWorkspaceImport({ headers, path });
  assert.equal(responseOf(refused.response).status, 503);
  assert.equal(readProperty(refused.error, 'code'), 'storage_unavailable');
  assert.ok(refused.response?.headers.has('retry-after'));
  assert.equal((await partsOf(path.importId))?.length, 1);
  t.mock.restoreAll();
  assert.equal(
    responseOf((await completeWorkspaceImport({ headers, path })).response)
      .status,
    200,
  );
});

for (const operation of ['start', 'abort'] as const) {
  await test(
    `a successor cannot reopen an intake while ${operation} already owns its delete claim`,
    { timeout: 8_000 },
    async (t) => {
      const scope = await createWorkspace({
        headers,
        body: { name: `Retire during ${operation}` },
      });
      assert.ok(scope.data);
      const archive = storedArchive([['retired.md', '# Import\n']]);
      const path = await stageArchive(archive, scope.data.workspaceId);
      const key = importKey(path.workspaceId, accountId, path.importId);
      const parts = await files.listParts(key);
      assert.ok(parts);
      assert.equal(await files.completeUpload(key, parts), 'completed');

      const admin = new pg.Pool({ connectionString: database.migrationUrl });
      const successorId = randomUUID();
      const deleting = Promise.withResolvers<void>();
      const proceed = Promise.withResolvers<void>();
      t.after(async () => {
        proceed.resolve();
        await coordination.releaseArchiveJob(successorId);
        await admin.end();
      });
      t.mock.method(objects, 'remove', async (objectKey: string) => {
        if (objectKey === key) {
          deleting.resolve();
          await proceed.promise;
        }
        await files.remove(objectKey);
      });
      const pending =
        operation === 'start'
          ? start(10)
          : abortWorkspaceImport({ headers, path });
      try {
        await Promise.race([
          deleting.promise,
          pending.then(async (answer) =>
            assert.fail(
              `The import request ended before deleting the intake. ${await diagnostics.report(
                `successor during ${operation}`,
                { status: answer.response?.status, error: answer.error },
              )}`,
            ),
          ),
        ]);
        await admin.query(
          'update archive_jobs set expires_at = clock_timestamp() where account_id = $1',
          [accountId],
        );
        const successorJob = await coordination.reserveArchiveJob(
          successorId,
          accountId,
          60_000,
          { account: 1, installation: 2 },
          archive.length,
        );
        assert.equal(successorJob.state, 'reserved');
        assert.equal(await files.size(key), archive.length);
        const successor = await completeWorkspaceImport({ headers, path });
        assert.equal(responseOf(successor.response).status, 404);
        assert.equal(await files.size(key), archive.length);
      } finally {
        proceed.resolve();
        await pending.catch(() => undefined);
      }
      assert.equal(
        responseOf((await pending).response).status,
        operation === 'start' ? 503 : 200,
      );
      assert.equal(await files.size(key), null);
    },
  );
}

await test('an import in parts still imports when the disk has room', async () => {
  const archive = storedArchive([['room/parts.md', '# Parts\n']]);
  const path = await stageArchive(archive);
  const completed = await completeWorkspaceImport({
    headers,
    path,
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
      const importId = await startedImport(archive.length);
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
      mockTimers(t, ['setTimeout']);
      t.mock.method(performance, 'now', () => 0);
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
      assert.deepEqual(await attemptObjects(importId), []);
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
      assert.deepEqual(await attemptObjects(importId), []);
    },
  );
}

for (const failure of ['quota timeout', 'takeover before write'] as const) {
  await test(`the same import can retry after ${failure}`, async (t) => {
    const archive = storedArchive([[`${failure}.md`, '# Lease\n']]);
    const importId = await startedImport(archive.length);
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
    assert.deepEqual(await attemptObjects(importId), []);
    t.mock.restoreAll();

    const retried = await completeWorkspaceImport({ headers, path });
    assert.equal(retried.error, undefined, JSON.stringify(retried.error));
    assert.equal(retried.data?.notes, 1);
    assert.equal(await objects.size(key), null);
    assert.deepEqual(await attemptObjects(importId), []);
  });
}

await test('an expired import can commit while the row blocks takeover', async (t) => {
  const archive = storedArchive([['held-lease.md', '# Lease\n']]);
  const { importId } = await stageArchive(archive);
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

function pauseAfterFirstImportBatch(t: TestContext) {
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  t.after(() => admin.end());
  const noteCommitted = Promise.withResolvers<void>();
  const finishFirstRequest = Promise.withResolvers<void>();
  const transact = content.transact.bind(content);
  let interrupted = false;
  t.mock.method(content, 'transact', async function <
    T,
  >(actor: Actor, scope: string, run: (tx: WorkspaceTransaction) => Promise<T>, options?: TransactOptions): Promise<T> {
    const value = await transact(actor, scope, run, options);
    if (
      !interrupted &&
      options?.archiveFence &&
      options.workload === 'changeset'
    ) {
      interrupted = true;
      noteCommitted.resolve();
      await finishFirstRequest.promise;
      throw new ArchiveCommitUnknownError();
    }
    return value;
  });
  return {
    waitForCommit: (first: ReturnType<typeof completeWorkspaceImport>) =>
      Promise.race([
        noteCommitted.promise,
        first.then((answer) => {
          throw new Error(
            `The import stopped before its first commit: ${JSON.stringify(readProperty(answer, 'error'))}`,
          );
        }),
      ]),
    expire: () =>
      admin.query(
        'update archive_jobs set expires_at = clock_timestamp() where account_id = $1',
        [accountId],
      ),
    release: finishFirstRequest.resolve,
  };
}

async function moveImportedNote(
  originalPath: string,
  movedPath: string,
): Promise<string> {
  const listed = await listFiles({
    headers,
    path: { workspaceId },
    query: { path: originalPath, limit: 1 },
  });
  const imported = listed.data?.files[0];
  assert.equal(imported?.path, originalPath);
  assert.ok(imported);
  const path = { workspaceId, fileId: imported.fileId };
  const note = await getFile({ headers, path });
  const tag = responseOf(note.response).headers.get('etag');
  assert.ok(tag);
  const moved = await updateFile({
    headers: { ...headers, 'if-match': tag },
    path,
    body: {
      path: movedPath,
      revisionId: randomUUID(),
      mutationId: randomUUID(),
      deviceId: 'integration-device',
    },
  });
  assert.equal(responseOf(moved.response).status, 200);
  return imported.fileId;
}

await test('a stopped import resumes after a moved note and saves the full result', async (t) => {
  const originalPath = 'stopped-import.md';
  const movedPath = 'moved-import.md';
  const imagePath = 'attachments/stopped-import.png';
  const image = await sharp({
    create: { width: 24, height: 24, channels: 3, background: 'green' },
  })
    .png()
    .toBuffer();
  const archive = storedArchive([
    [originalPath, '# Imported\n'],
    [imagePath, image],
    ['skipped.csv', 'a,b\n'],
  ]);
  const importId = await startedImport(archive.length);
  const path = { workspaceId, importId };
  const intake = importKey(workspaceId, accountId, importId);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  const paused = pauseAfterFirstImportBatch(t);
  const first = completeWorkspaceImport({ headers, path });
  const filesInWorkspace = () =>
    listFiles({
      headers,
      path: { workspaceId },
      query: { limit: 500, sort: 'path' },
    });
  try {
    await paused.waitForCommit(first);
    const fileId = await moveImportedNote(originalPath, movedPath);
    const busy = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(busy.response).status, 429);
    assert.equal(readProperty(busy.error, 'code'), 'archive_job_running');
    await paused.expire();
    assert.equal(await objects.size(intake), archive.length);
    const abandoned = await attemptObjects(importId);
    assert.equal(abandoned.length, 1);
    const room = attachments.workspaceRoom.bind(attachments);
    let outOfRoom = true;
    t.mock.method(
      attachments,
      'workspaceRoom',
      (...args: Parameters<typeof room>) => {
        if (!outOfRoom) return room(...args);
        outOfRoom = false;
        return Promise.resolve(0n);
      },
    );
    const refused = await completeWorkspaceImport({ headers, path });
    assert.equal(readProperty(refused.error, 'code'), 'quota_exceeded');
    assert.equal(await objects.size(intake), archive.length);
    assert.deepEqual(await attemptObjects(importId), abandoned);
    const retried = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(retried.response).status, 200);
    assert.deepEqual(retried.data, {
      notes: 1,
      attachments: 1,
      skipped: { files: 1, kinds: ['csv'] },
    });
    assert.equal(await objects.size(intake), null);
    // The interrupted request cannot clean up its own copy after a crash.
    assert.deepEqual(await attemptObjects(importId), abandoned);
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    await cleanup(new Date(Date.now() + 2 * 60 * 60 * 1_000));
    assert.deepEqual(await attemptObjects(importId), []);
    const again = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(again.response).status, 200);
    assert.deepEqual(again.data, retried.data);
    const listed = (await filesInWorkspace()).data?.files;
    assert.ok(listed);
    assert.equal(
      listed.find((entry) => entry.path === movedPath)?.fileId,
      fileId,
    );
    assert.ok(!listed.some((entry) => entry.path === originalPath));
    assert.equal(listed.filter((entry) => entry.path === imagePath).length, 1);
  } finally {
    paused.release();
    await first;
  }
});

function firstNoteBatch(
  folder: string,
): readonly (readonly [string, string])[] {
  return Array.from(
    { length: maxFilesPerChangeset },
    (_, index) =>
      [`${folder}/note-${String(index)}.md`, '# Note\n\n## Heading\n'] as const,
  );
}

async function stageArchive(archive: Buffer<ArrayBuffer>, scope = workspaceId) {
  const started = await start(archive.length, scope);
  assert.ok(started.data, JSON.stringify(started.error));
  const { importId } = started.data;
  assert.equal((await part(importId, 1, archive, scope)).error, undefined);
  return { workspaceId: scope, importId };
}

async function importedNoteTextAt(
  path: string,
  scope = workspaceId,
): Promise<string> {
  const listed = await listFiles({
    headers,
    path: { workspaceId: scope },
    query: { path, limit: 1 },
  });
  const followUp = listed.data?.files[0];
  assert.equal(followUp?.path, path);
  assert.ok(followUp);
  const note = await getFile({
    headers,
    path: { workspaceId: scope, fileId: followUp.fileId },
  });
  assert.ok(typeof note.data?.head?.text === 'string');
  return note.data.head.text;
}

await test('a mixed archive imports the same note bytes as main', async () => {
  const notes = [
    'GoldenVault/Home.md',
    'GoldenVault/Notes/Plain.md',
    'GoldenVault/Notes/With space.md',
    'GoldenVault/Notes/Café.md',
  ];
  const pictures = [
    'GoldenVault/map|sheet.png',
    'GoldenVault/Pasted image.png',
    'attachments/GoldenVault/kept.png',
  ];
  const source = [
    '# Golden vault',
    '',
    '[Plain](Notes/Plain.md#heading) and [[With space#Next steps|Space]].',
    '[Coffee](Notes/Café.md#coffee) and [[Café]].',
    '',
    '![Map](map%7Csheet.png) and ![[Pasted image.png]]',
    '![Kept](../attachments/GoldenVault/kept.png)',
    '',
    '| Link | Text |',
    '| --- | --- |',
    String.raw`| [[Plain#Heading\|Table link]] | untouched |`,
    '',
    '`[[Plain]]` and [remote](https://example.com/a#remote).',
    '',
  ].join('\n');
  // Captured from origin/main at 7be06d9aa.
  const golden = [
    '# Golden vault',
    '',
    '[Plain](Notes/Plain.md#heading) and [Space](Notes/With%20space.md#next-steps).',
    '[Coffee](Notes/Café.md#coffee) and [Café](Notes/Café.md).',
    '',
    '![Map](../attachments/GoldenVault/map|sheet.png) and ![Pasted image.png](../attachments/GoldenVault/Pasted%20image.png)',
    '![Kept](../attachments/GoldenVault/kept.png)',
    '',
    '| Link | Text |',
    '| --- | --- |',
    '| [Table link](Notes/Plain.md#heading) | untouched |',
    '',
    '`[[Plain]]` and [remote](https://example.com/a#remote).',
    '',
  ].join('\n');
  const image = await sharp({
    create: { width: 24, height: 24, channels: 3, background: 'green' },
  })
    .png()
    .toBuffer();
  const archive = storedArchive([
    ...notes.map(
      (path, index) => [path, index === 0 ? source : '# Target\n'] as const,
    ),
    ...pictures.map((path) => [path, image] as const),
  ]);
  const importId = await startedImport(archive.length);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  const result = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(result.response).status, 200);
  assert.equal(result.data?.attachments, pictures.length);
  for (const [index, path] of notes.entries())
    assert.equal(
      await importedNoteTextAt(path),
      index === 0 ? golden : '# Target\n',
    );
});

await test('resumed and uninterrupted imports produce the same paths and file bytes', async (t) => {
  const folder = 'ResumeParity';
  const later = `${folder}/follow-up.md`;
  const imagePath = `attachments/${folder}/chart.png`;
  const image = await sharp({
    create: { width: 24, height: 24, channels: 3, background: 'green' },
  })
    .png()
    .toBuffer();
  const note =
    '# Follow-up\n\n[[note-0#Heading|Earlier note]]\n\n![Chart](chart.png)\n\n![[chart.png]]\n';
  const archive = storedArchive([
    ...firstNoteBatch(folder),
    [later, note],
    [`${folder}/chart.png`, image],
  ]);
  const newWorkspace = async (name: string) => {
    const workspace = await createWorkspace({ headers, body: { name } });
    assert.ok(workspace.data);
    return workspace.data.workspaceId;
  };
  const uninterruptedScope = await newWorkspace('Uninterrupted import');
  const baseline = await completeWorkspaceImport({
    headers,
    path: await stageArchive(archive, uninterruptedScope),
  });
  assert.equal(responseOf(baseline.response).status, 200);

  const resumedScope = await newWorkspace('Resumed import');
  const path = await stageArchive(archive, resumedScope);
  const paused = pauseAfterFirstImportBatch(t);
  const first = completeWorkspaceImport({ headers, path });
  try {
    await paused.waitForCommit(first);
    await paused.expire();
    const resumed = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(resumed.response).status, 200);
    assert.deepEqual(resumed.data, baseline.data);
  } finally {
    paused.release();
    await first;
  }

  const exportedFiles = async (scope: string) => {
    const exported = await exportWorkspace({
      headers,
      path: { workspaceId: scope },
    });
    const status = responseOf(exported.response).status;
    assert.equal(
      status,
      200,
      status === 200
        ? undefined
        : await diagnostics.report('resumed parity export', exported.error),
    );
    assert.ok(exported.data);
    return readArchive(Buffer.from(await exported.data.arrayBuffer()));
  };
  const baselineEntries = await exportedFiles(uninterruptedScope);
  const resumedEntries = await exportedFiles(resumedScope);
  assert.deepEqual(resumedEntries, baselineEntries);
  assert.deepEqual(resumedEntries.get(imagePath), image);

  const text = await importedNoteTextAt(later, resumedScope);
  assert.deepEqual(
    extractAttachmentRefs(text, later).map((ref) => ref.targetPath),
    [imagePath, imagePath],
  );
  const listed = await listFiles({
    headers,
    path: { workspaceId: resumedScope },
    query: { path: imagePath, limit: 1 },
  });
  const picture = listed.data?.files[0];
  assert.equal(picture?.path, imagePath);
  assert.ok(picture?.headRevisionId);
  const downloaded = await getAttachmentRevision({
    headers,
    path: { workspaceId: resumedScope, revisionId: picture.headRevisionId },
  });
  assert.equal(responseOf(downloaded.response).status, 200);
  assert.ok(downloaded.data);
  assert.deepEqual(Buffer.from(await downloaded.data.arrayBuffer()), image);
});

await test('a resumed import refuses a path taken between batches', async (t) => {
  const folder = 'ResumeConflict';
  const next = `${folder}/next.md`;
  const taken = `${folder}/taken.md`;
  const archive = storedArchive([
    ...firstNoteBatch(folder),
    [next, '# Next batch\n'],
    [taken, '# From the ZIP\n'],
  ]);
  const path = await stageArchive(archive);
  const paused = pauseAfterFirstImportBatch(t);
  const first = completeWorkspaceImport({ headers, path });
  try {
    await paused.waitForCommit(first);
    const existingId = randomUUID();
    const created = await createFile({
      headers,
      path: { workspaceId },
      body: {
        fileId: existingId,
        path: taken,
        revisionId: randomUUID(),
        mutationId: randomUUID(),
        deviceId: 'integration-device',
        document: firstSave('# User edit\n'),
      },
    });
    assert.equal(responseOf(created.response).status, 201);
    await paused.expire();
    const refused = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(refused.response).status, 409);
    assert.equal(readProperty(refused.error, 'code'), 'path_conflict');
    assert.equal(readProperty(refused.error, 'reason'), 'import_retained');
    assert.equal(await importedNoteTextAt(taken), '# User edit\n');
    const listed = await listFiles({
      headers,
      path: { workspaceId },
      query: { path: next, limit: 1 },
    });
    assert.deepEqual(listed.data?.files, []);

    const moved = `${folder}/user-note.md`;
    assert.equal(await moveImportedNote(taken, moved), existingId);
    const resumed = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(resumed.response).status, 200);
    assert.equal(resumed.data?.notes, maxFilesPerChangeset + 2);
    assert.equal(await importedNoteTextAt(taken), '# From the ZIP\n');
    assert.equal(await importedNoteTextAt(next), '# Next batch\n');
    assert.equal(await importedNoteTextAt(moved), '# User edit\n');
  } finally {
    paused.release();
    await first;
  }
});

await test('a checkpoint rejects a replaced legacy ZIP of the same size and file count', async (t) => {
  const originalNote = 'legacy-checkpoint.md';
  const originalImage = 'attachments/legacy-old.png';
  const replacedImage = 'attachments/legacy-new.png';
  const image = await sharp({
    create: { width: 24, height: 24, channels: 3, background: 'green' },
  })
    .png()
    .toBuffer();
  const archive = storedArchive([
    [originalNote, '# First\n'],
    [originalImage, image],
  ]);
  const replacement = storedArchive([
    [originalNote, '# Other\n'],
    [replacedImage, image],
  ]);
  assert.equal(replacement.length, archive.length);
  const importId = await startedImport(archive.length);
  const path = { workspaceId, importId };
  const key = importKey(workspaceId, accountId, importId);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  const parts = await files.listParts(key);
  assert.ok(parts);
  assert.equal(
    await files.completeUpload(key, parts, undefined, { legacy: true }),
    'completed',
  );
  assert.equal(await files.listParts(key), null);
  const paused = pauseAfterFirstImportBatch(t);
  const first = completeWorkspaceImport({ headers, path });
  try {
    await paused.waitForCommit(first);
    await paused.expire();
    await files.write(key, Readable.from([replacement]), replacement.length);
    const refused = await completeWorkspaceImport({ headers, path });
    const response = responseOf(refused.response);
    assert.equal(response.status, 422);
    assert.equal(readProperty(refused.error, 'code'), 'archive_invalid');
    assert.equal(readProperty(refused.error, 'reason'), 'import_retained');
    assert.equal(response.headers.has('retry-after'), false);
    for (const filePath of [originalImage, replacedImage]) {
      const listed = await listFiles({
        headers,
        path: { workspaceId },
        query: { path: filePath, limit: 1 },
      });
      assert.deepEqual(listed.data?.files, []);
    }
    await files.write(key, Readable.from([archive]), archive.length);
    const resumed = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(resumed.response).status, 200);
    assert.equal(resumed.data?.attachments, 1);
  } finally {
    paused.release();
    await first;
  }
});

await test('lease loss during cleanup keeps the committed import successful', async (t) => {
  const archive = storedArchive([['cleanup-lease.md', '# Lease\n']]);
  const importId = await startedImport(archive.length);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  let leaseSignal: AbortSignal | undefined;
  t.mock.method(objects, 'read', (key: string, signal: AbortSignal) => {
    leaseSignal = signal;
    return files.read(key, signal);
  });
  t.mock.method(coordination, 'renewArchiveJob', () => Promise.resolve(false));
  t.mock.method(objects, 'remove', async (key: string) => {
    t.mock.timers.tick(20_000);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(leaseSignal?.aborted, true);
    await files.remove(key);
  });
  mockTimers(t, ['setTimeout']);
  const answer = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(answer.response).status, 200);
  assert.equal(answer.data?.notes, 1);
  const key = importKey(workspaceId, accountId, importId);
  assert.equal(await objects.size(key), null);
  assert.deepEqual(await attemptObjects(importId), []);
});

await test('a multipart completion timeout permits retry with the same upload', async (t) => {
  const archive = storedArchive([['complete-timeout.md', '# Retry\n']]);
  const importId = await startedImport(archive.length);
  const path = { workspaceId, importId };
  assert.equal((await part(importId, 1, archive)).error, undefined);
  t.mock.method(objects, 'completeUpload', () => {
    throw new S3ServiceException({
      name: 'RequestTimeout',
      $fault: 'client',
      $metadata: { httpStatusCode: 400 },
    });
  });
  const unavailable = await completeWorkspaceImport({ headers, path });
  assert.equal(responseOf(unavailable.response).status, 503);
  assert.equal(readProperty(unavailable.error, 'code'), 'storage_unavailable');
  assert.ok(unavailable.response?.headers.has('retry-after'));
  t.mock.restoreAll();
  const retried = await completeWorkspaceImport({ headers, path });
  assert.equal(responseOf(retried.response).status, 200);
  assert.equal(retried.data?.notes, 1);
});

for (const failure of ['metadata', 'delete'] as const) {
  await test(`the archive outbox cleans up staged image bytes after a ${failure} failure`, async (t) => {
    const image = await sharp({
      create: { width: 2, height: 2, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    const path = await stageArchive(
      storedArchive([['attachments/cleanup.png', image]]),
    );
    const write = t.mock.method(objects, 'write');
    t.mock.method(attachments, 'saveTemporaryAttachment', () => {
      throw new Error('The metadata write failed.');
    });
    if (failure === 'delete') {
      t.mock.method(objects, 'remove', (key: string) => {
        if (key.includes('-attachment-')) throw new Error('The delete failed.');
        return files.remove(key);
      });
    }
    const failed = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(failed.response).status, 500);
    const staged = write.mock.calls[0]?.arguments[0];
    assert.ok(staged);
    assert.equal(
      await files.size(staged),
      failure === 'delete' ? image.length : null,
    );

    const due = new Date(Date.now() + 2 * 60 * 60 * 1_000);
    const pending = await coordination.dueArchiveDeletes(due);
    assert.equal(
      pending.some((entry) => entry.key === staged),
      failure === 'delete',
    );
    t.mock.restoreAll();
    const cleanup = createObjectCleanup(
      objects,
      join(storageRoot, 'tmp'),
      coordination,
    );
    await cleanup(due);
    assert.equal(await files.size(staged), null);
  });
}

for (const operation of ['write', 'promote'] as const) {
  await test(`temporary storage failure during image ${operation} can retry the import`, async (t) => {
    const image = await sharp({
      create: { width: 2, height: 2, channels: 3, background: 'blue' },
    })
      .png()
      .toBuffer();
    const path = await stageArchive(
      storedArchive([[`attachments/retry-${operation}.png`, image]]),
    );
    const storage = t.mock.method(objects, operation, () => {
      throw new S3ServiceException({
        name: 'SlowDown',
        $fault: 'server',
        $metadata: { httpStatusCode: 503 },
      });
    });
    const failed = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(failed.response).status, 503);
    assert.equal(readProperty(failed.error, 'code'), 'storage_unavailable');
    assert.ok(failed.response?.headers.has('retry-after'));
    assert.equal(storage.mock.callCount(), 1);
    t.mock.restoreAll();
    const retried = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(retried.response).status, 200);
    assert.equal(retried.data?.attachments, 1);
  });
}

function startLegacyImportServer() {
  return startTestServer({
    environment: { ...environment, TIDYNOTEBOOK_ARCHIVE_INTAKE_V2: 'off' },
    handlers: (value) =>
      createHandlers(value, undefined, {
        store: identity,
        content,
        attachments,
        archiveJobs: coordinatedArchiveJobs(coordination),
      }),
    identity: adapter.resolver,
  });
}

for (const { notes, unexpected } of [
  { notes: 0, unexpected: false },
  { notes: 1, unexpected: false },
  { notes: 1, unexpected: true },
])
  await test(`legacy completion retries after ${unexpected ? 'an unexpected' : 'a temporary'} image write error and ${notes} committed notes`, async (t) => {
    const legacy = await startLegacyImportServer();
    t.after(() => legacy.close());
    const image = await sharp({
      create: { width: 2, height: 2, channels: 3, background: 'green' },
    })
      .png()
      .toBuffer();
    const archive = storedArchive([
      ...(notes
        ? [
            [
              `legacy-note-before-image-${String(unexpected)}.md`,
              '# Imported\n',
            ] as const,
          ]
        : []),
      [`attachments/retry-legacy-${notes}-${String(unexpected)}.png`, image],
    ]);
    const path = await stageArchive(archive);
    const intake = importKey(workspaceId, accountId, path.importId);
    const joinUpload = t.mock.method(objects, 'completeUpload');
    const write = t.mock.method(objects, 'write', () => {
      if (unexpected)
        throw Object.assign(new Error('Could not write the image.'), {
          code: 'EIO',
        });
      throw new S3ServiceException({
        name: 'SlowDown',
        $fault: 'server',
        $metadata: { httpStatusCode: 503 },
      });
    });
    const complete = () =>
      completeWorkspaceImport({ baseUrl: legacy.baseUrl, headers, path });
    const failed = await complete();
    const code = unexpected ? 'import_incomplete' : 'storage_unavailable';
    assert.equal(joinUpload.mock.calls[0]?.arguments[3]?.legacy, true);
    assert.equal(responseOf(failed.response).status, 503);
    if (!unexpected) assert.ok(failed.response?.headers.has('retry-after'));
    assert.equal(readProperty(failed.error, 'code'), code);
    if (notes > 0) {
      assert.match(
        String(readProperty(failed.error, 'detail')),
        /1 of 2 files were saved/,
      );
      const failedAgain = await complete();
      assert.equal(responseOf(failedAgain.response).status, 503);
      if (!unexpected)
        assert.ok(failedAgain.response?.headers.has('retry-after'));
      assert.equal(readProperty(failedAgain.error, 'code'), code);
      assert.match(
        String(readProperty(failedAgain.error, 'detail')),
        /1 of 2 files were saved/,
      );
    }
    assert.equal(write.mock.callCount(), notes + 1);
    assert.equal(await files.size(intake), archive.length);
    write.mock.restore();
    const retried = await complete();
    assert.equal(responseOf(retried.response).status, 200);
    assert.equal(retried.data?.notes, notes);
    assert.equal(retried.data?.attachments, 1);
    assert.equal(await files.size(intake), null);
  });

await test('a legacy conflict reports committed files and keeps its checkpoint', async (t) => {
  const legacy = await startLegacyImportServer();
  t.after(() => legacy.close());
  const directory = 'LegacyConflict';
  const taken = `${directory}/later.md`;
  const path = await stageArchive(
    storedArchive([...firstNoteBatch(directory), [taken, '# Archive\n']]),
  );
  const transact = content.transact.bind(content);
  let contributed = false;
  t.mock.method(content, 'transact', async function <
    T,
  >(actor: Actor, scope: string, run: (tx: WorkspaceTransaction) => Promise<T>, options?: TransactOptions): Promise<T> {
    const value = await transact(actor, scope, run, options);
    if (
      !contributed &&
      options?.archiveFence &&
      options.workload === 'changeset'
    ) {
      contributed = true;
      const occupied = await createFile({
        headers,
        path: { workspaceId },
        body: {
          fileId: randomUUID(),
          path: taken,
          revisionId: randomUUID(),
          mutationId: randomUUID(),
          deviceId: 'integration-device',
          document: firstSave('# User edit\n'),
        },
      });
      assert.equal(responseOf(occupied.response).status, 201);
    }
    return value;
  });
  const complete = () =>
    completeWorkspaceImport({ baseUrl: legacy.baseUrl, headers, path });
  const refused = await complete();
  assert.equal(readProperty(refused.error, 'code'), 'import_incomplete');
  assert.ok(
    String(readProperty(refused.error, 'detail')).startsWith(
      `${String(maxFilesPerChangeset)} of ${String(maxFilesPerChangeset + 1)} files were saved.`,
    ),
  );
  await moveImportedNote(taken, `${directory}/user.md`);
  assert.equal((await complete()).data?.notes, maxFilesPerChangeset + 1);
});

await test(
  'an interrupted legacy import cannot replay a moved note',
  { timeout: 8_000 },
  async (t) => {
    const legacy = await startLegacyImportServer();
    t.after(() => legacy.close());
    const originalPath = 'interrupted-legacy.md';
    const movedPath = 'moved-legacy.md';
    const image = await sharp({
      create: { width: 2, height: 2, channels: 3, background: 'purple' },
    })
      .png()
      .toBuffer();
    const archive = storedArchive([
      [originalPath, '# Imported\n'],
      ['attachments/interrupted-legacy.png', image],
    ]);
    const path = await stageArchive(archive);
    const intake = importKey(workspaceId, accountId, path.importId);
    const paused = pauseAfterFirstImportBatch(t);
    const complete = () =>
      completeWorkspaceImport({ baseUrl: legacy.baseUrl, headers, path });
    const first = complete();
    try {
      await paused.waitForCommit(first);
      await moveImportedNote(originalPath, movedPath);
      await paused.expire();
      const successor = await coordinatedArchiveJobs(coordination).reserve(
        accountId,
        0,
      );
      await successor.release();
      assert.equal(await files.size(intake), archive.length);
      const resumed = await complete();
      assert.equal(responseOf(resumed.response).status, 200);
      assert.equal(resumed.data?.notes, 1);
      assert.equal(resumed.data?.attachments, 1);
      const original = await listFiles({
        headers,
        path: { workspaceId },
        query: { path: originalPath, limit: 1 },
      });
      assert.equal(
        original.data?.files.some((file) => file.path === originalPath),
        false,
      );
    } finally {
      paused.release();
      await first;
    }
  },
);

await test('a timed-out join can retry with a replacement part', async (t) => {
  const original = storedArchive([['old.md', '# Archive\n']]);
  const replacement = storedArchive([['new.md', '# Archive\n']]);
  assert.equal(original.length, replacement.length);
  const importId = await startedImport(original.length);
  const path = { workspaceId, importId };
  assert.equal((await part(importId, 1, original)).error, undefined);
  t.mock.method(objects, 'completeUpload', () => {
    throw new S3ServiceException({
      name: 'RequestTimeout',
      $fault: 'client',
      $metadata: { httpStatusCode: 400 },
    });
  });
  assert.equal(
    responseOf((await completeWorkspaceImport({ headers, path })).response)
      .status,
    503,
  );
  t.mock.restoreAll();
  assert.equal((await part(importId, 1, replacement)).error, undefined);
  const retried = await completeWorkspaceImport({ headers, path });
  assert.equal(responseOf(retried.response).status, 200);
  assert.equal(retried.data?.notes, 1);
});

await test(
  'a completion returns the saved result if storage disappeared during lookup',
  { timeout: 8_000 },
  async (t) => {
    const archive = storedArchive([['lookup-race.md', '# Saved\n']]);
    const importId = await startedImport(archive.length);
    const path = { workspaceId, importId };
    assert.equal((await part(importId, 1, archive)).error, undefined);
    const waiting = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let reads = 0;
    t.mock.method(objects, 'declaredSize', async (key: string) => {
      if (++reads === 1) {
        waiting.resolve();
        await resume.promise;
      }
      return files.declaredSize(key);
    });
    const first = completeWorkspaceImport({ headers, path });
    try {
      await waiting.promise;
      const saved = await completeWorkspaceImport({ headers, path });
      assert.equal(responseOf(saved.response).status, 200);
      resume.resolve();
      const replay = await first;
      assert.equal(responseOf(replay.response).status, 200);
      assert.deepEqual(replay.data, saved.data);
    } finally {
      resume.resolve();
      await first.catch(() => undefined);
    }
  },
);

await test('a successful import acknowledges all of its pending deletes', async (t) => {
  const archive = storedArchive([['acknowledged-cleanup.md', '# Saved\n']]);
  const importId = await startedImport(archive.length);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  const saved = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(saved.response).status, 200);

  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  t.after(() => admin.end());
  const { rows } = await admin.query(
    'select object_key from archive_import_deletes where object_key = $1 or starts_with(object_key, $2)',
    [
      importKey(workspaceId, accountId, importId),
      importAttemptPrefix(workspaceId, accountId, importId),
    ],
  );
  assert.deepEqual(rows, []);
});

await test('terminal cleanup confirms the session ended before it deletes the intake', async (t) => {
  const archive = storedArchive([['late-intake.md', '# Saved\n']]);
  const importId = await startedImport(archive.length);
  const intake = importKey(workspaceId, accountId, importId);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  let sessionEnded = false;
  t.mock.method(objects, 'abortUploadSession', async (key: string) => {
    await files.write(key, Readable.from([archive]), archive.length);
    await files.abortUploadSession(key, null);
    sessionEnded = true;
  });
  const remove = t.mock.method(objects, 'remove', async (key: string) => {
    if (key === intake) assert.equal(sessionEnded, true);
    await files.remove(key);
  });
  const saved = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(saved.response).status, 200);
  assert.ok(remove.mock.calls.some(({ arguments: [key] }) => key === intake));
  assert.equal(sessionEnded, true);
  assert.equal(await files.size(intake), null);
});

await test('the scheduled archive cleanup drains more than one batch per run', async (t) => {
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  t.after(() => admin.end());
  const prefix = importAttemptPrefix(workspaceId, accountId, randomUUID());
  await admin.query(
    `insert into archive_import_deletes (workspace_id, account_id, object_key, action, due_at)
     select $1, $2, $3 || i || '.zip', 'object', clock_timestamp() - interval '1 minute'
     from generate_series(1, 125) i`,
    [workspaceId, accountId, prefix],
  );
  const sample = `${prefix}125.zip`;
  await files.write(sample, Readable.from([Buffer.from('late')]), 4);
  const remove = t.mock.method(objects, 'remove');
  // A step that fails is queued again an hour later. The count names that
  // cause when a row stays, in place of a bare difference of rows.
  let failedSteps = 0;
  const cleanup = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    coordination,
    () => {
      failedSteps += 1;
    },
  );
  await cleanup();
  const calls = remove.mock.calls.filter(({ arguments: [key] }) =>
    key.startsWith(prefix),
  );
  assert.equal(calls.length, 125);
  assert.equal(await files.size(sample), null);
  const { rows } = await admin.query(
    'select object_key from archive_import_deletes where starts_with(object_key, $1)',
    [prefix],
  );
  assert.deepEqual(
    rows,
    [],
    `${String(failedSteps)} cleanup steps failed and were queued again`,
  );
});

await test('a cleanup run leaves entries due if its deadline passes before the retry can be recorded', async (t) => {
  const admin = new pg.Pool({ connectionString: database.migrationUrl });
  t.after(() => admin.end());
  const prefix = importAttemptPrefix(workspaceId, accountId, randomUUID());
  const now = new Date();
  const dueAt = new Date(now.getTime() - 60_000);
  await admin.query(
    `insert into archive_import_deletes (workspace_id, account_id, object_key, action, due_at)
     select $1, $2, $3 || i || '.zip', 'object', $4 from generate_series(1, 3) i`,
    [workspaceId, accountId, prefix, dueAt],
  );
  let elapsed = 0;
  t.mock.method(performance, 'now', () => elapsed);
  const attempted: string[] = [];
  const first = `${prefix}1.zip`;
  t.mock.method(objects, 'remove', (key: string) => {
    attempted.push(key);
    if (key === first && attempted.length === 1) {
      elapsed = 60_000;
      throw new Error('The object store timed out.');
    }
    return files.remove(key);
  });
  const cleanup = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    coordination,
  );
  const queued = () =>
    admin.query<{ key: string; due: Date }>(
      'select object_key as key, due_at as due from archive_import_deletes where starts_with(object_key, $1) order by object_key',
      [prefix],
    );
  await cleanup(now);
  assert.deepEqual(attempted, [first]);
  assert.deepEqual((await queued()).rows, [
    { key: first, due: dueAt },
    { key: `${prefix}2.zip`, due: dueAt },
    { key: `${prefix}3.zip`, due: dueAt },
  ]);

  elapsed = 0;
  await cleanup(now);
  assert.deepEqual(attempted, [
    first,
    first,
    `${prefix}2.zip`,
    `${prefix}3.zip`,
  ]);
  assert.deepEqual((await queued()).rows, []);
});

await test('the scheduled cleanup checks again after an unconfirmed copy', async (t) => {
  const archive = storedArchive([['unconfirmed-copy.md', '# Retry\n']]);
  const importId = await startedImport(archive.length);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  let attemptKey: string | undefined;
  t.mock.method(objects, 'copy', (_from: string, to: string) => {
    attemptKey = to;
    throw new S3ServiceException({
      name: 'RequestTimeout',
      $fault: 'client',
      $metadata: { httpStatusCode: 400 },
    });
  });
  const answer = await completeWorkspaceImport({
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(answer.response).status, 503);
  assert.ok(attemptKey);
  assert.equal(await files.size(attemptKey), null);
  assert.equal(
    await files.size(importKey(workspaceId, accountId, importId)),
    archive.length,
  );

  await files.write(attemptKey, Readable.from([archive]), archive.length);
  const cleanup = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    coordination,
  );
  await cleanup(new Date(Date.now() + 2 * 60 * 60 * 1000));
  assert.equal(await files.size(attemptKey), null);
});

await test('abort preserves a copy in progress and the outbox removes a late copy', async (t) => {
  const archive = storedArchive([['cancelled-copy.md', '# Retry\n']]);
  const importId = await startedImport(archive.length);
  const path = { workspaceId, importId };
  assert.equal((await part(importId, 1, archive)).error, undefined);
  let attemptKey: string | undefined;
  t.mock.method(objects, 'copy', async (_from: string, to: string) => {
    attemptKey = to;
    const cancelled = await abortWorkspaceImport({ headers, path });
    assert.equal(responseOf(cancelled.response).status, 429);
    assert.equal(readProperty(cancelled.error, 'code'), 'archive_job_running');
    assert.ok(cancelled.response?.headers.has('retry-after'));
    assert.equal(await files.size(_from), archive.length);
    return { copied: false, settled: false };
  });
  const answer = await completeWorkspaceImport({ headers, path });
  assert.equal(responseOf(answer.response).status, 404);
  assert.ok(attemptKey);
  assert.equal(await files.size(attemptKey), null);
  assert.deepEqual((await abortWorkspaceImport({ headers, path })).data, {
    removed: true,
  });

  await files.write(attemptKey, Readable.from([archive]), archive.length);
  const cleanup = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    coordination,
  );
  await cleanup(new Date(Date.now() + 2 * 60 * 60 * 1000));
  assert.equal(await files.size(attemptKey), null);
});

await test('a throttled attempt delete leaves the saved result and the cleanup job retries', async (t) => {
  const archive = storedArchive([['throttled-delete.md', '# Saved\n']]);
  const importId = await startedImport(archive.length);
  const path = { workspaceId, importId };
  const key = importKey(workspaceId, accountId, importId);
  assert.equal((await part(importId, 1, archive)).error, undefined);
  let attempt: string | undefined;
  const abort = t.mock.method(objects, 'abortUploadSession');
  const marker = t.mock.method(objects, 'removeUploadMarker');
  t.mock.method(objects, 'remove', async (objectKey: string) => {
    if (
      objectKey.startsWith(
        importAttemptPrefix(workspaceId, accountId, importId),
      ) &&
      attempt === undefined
    ) {
      attempt = objectKey;
      throw new S3ServiceException({
        name: 'SlowDown',
        $fault: 'server',
        $metadata: { httpStatusCode: 503 },
      });
    }
    await files.remove(objectKey);
  });
  const saved = await completeWorkspaceImport({ headers, path });
  assert.equal(responseOf(saved.response).status, 200);
  assert.equal(saved.data?.notes, 1);
  assert.equal(abort.mock.callCount(), 1);
  assert.equal(marker.mock.callCount(), 1);
  assert.equal(await files.size(key), null);
  assert.equal(await files.declaredSize(key), null);
  assert.ok(attempt);
  assert.equal(await files.size(attempt), archive.length);

  // A storage operation that completes late can leave the same key again.
  await files.remove(attempt);
  await files.write(attempt, Readable.from([archive]), archive.length);
  const cleanup = createObjectCleanup(
    objects,
    join(storageRoot, 'tmp'),
    coordination,
  );
  const due = new Date(Date.now() + 2 * 60 * 60 * 1000);
  await cleanup(due);
  await cleanup(due);
  assert.equal(await files.size(attempt), null);
  assert.deepEqual(
    (await completeWorkspaceImport({ headers, path })).data,
    saved.data,
  );
});

for (const failure of ['S3 503', 'S3 RequestTimeout', 'stream reset']) {
  await test(`the same import can retry after a ${failure}`, async (t) => {
    const archive = storedArchive([[`${failure}.md`, '# Retry\n']]);
    const importId = await startedImport(archive.length);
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
      if (failure === 'S3 RequestTimeout')
        throw new S3ServiceException({
          name: 'RequestTimeout',
          $fault: 'client',
          $metadata: { httpStatusCode: 400 },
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
    assert.deepEqual(await attemptObjects(importId), []);
    t.mock.restoreAll();
    const retried = await completeWorkspaceImport({ headers, path });
    assert.equal(retried.data?.notes, 1);
    assert.equal(await files.size(key), null);
    assert.deepEqual(await attemptObjects(importId), []);
  });
}

for (const verification of ['available', 'unavailable', 'after takeover']) {
  await test(`an import handles a lost commit acknowledgement with verification ${verification}`, async (t) => {
    const archive = storedArchive([[`ack-${verification}.md`, '# Receipt\n']]);
    const importId = await startedImport(archive.length);
    const path = { workspaceId, importId };
    const key = importKey(workspaceId, accountId, importId);
    assert.equal((await part(importId, 1, archive)).error, undefined);
    const original: unknown = Reflect.get(pg.Client.prototype, 'query');
    assert.ok(typeof original === 'function');
    const savingResult = new WeakSet<pg.Client>();
    let lostAck = false;
    let takeover: Promise<unknown> | undefined;
    const admin = new pg.Pool({ connectionString: database.migrationUrl });
    const successor = randomUUID();
    t.after(async () => {
      await coordination.releaseArchiveJob(successor);
      await admin.end();
    });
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
          sql.includes('insert into public.archive_import_results')
        ) {
          savingResult.add(this);
        }
        if (
          lostAck &&
          verification === 'unavailable' &&
          typeof sql === 'string' &&
          sql.includes('mutation_receipts')
        )
          throw disconnect();
        if (
          !lostAck &&
          savingResult.has(this) &&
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
              if (verification === 'after takeover') {
                takeover = admin
                  .query(
                    'update archive_jobs set expires_at = clock_timestamp() where account_id = $1',
                    [accountId],
                  )
                  .then(async () => {
                    const held = await coordination.reserveArchiveJob(
                      successor,
                      accountId,
                      60_000,
                      { account: 1, installation: 2 },
                      archive.length,
                    );
                    assert.equal(held.state, 'reserved');
                  });
                void takeover.then(
                  () => Reflect.apply(callback, undefined, [disconnect()]),
                  (failure: unknown) =>
                    Reflect.apply(callback, undefined, [failure]),
                );
                return;
              }
              return Reflect.apply(callback, undefined, [disconnect()]);
            },
          ]);
        }
        return Reflect.apply(original, this, args);
      },
    );
    const answer = await completeWorkspaceImport({ headers, path });
    assert.equal(lostAck, true);
    if (takeover) await takeover;
    if (verification !== 'unavailable') {
      assert.equal(responseOf(answer.response).status, 200);
      assert.equal(answer.data?.notes, 1);
      assert.equal(await files.size(key), null);
      if (verification === 'available')
        assert.deepEqual(await attemptObjects(importId), []);
    } else {
      assert.equal(responseOf(answer.response).status, 503);
      assert.equal(readProperty(answer.error, 'code'), 'import_commit_unknown');
      assert.match(
        String(readProperty(answer.error, 'detail')),
        /could not confirm which files were saved/,
      );
      assert.equal(await files.size(key), archive.length);
    }
    t.mock.restoreAll();
    if (takeover) {
      const refused = await abortWorkspaceImport({ headers, path });
      assert.equal(responseOf(refused.response).status, 429);
      assert.equal(readProperty(refused.error, 'code'), 'archive_job_running');
      await coordination.releaseArchiveJob(successor);
    }
    const removed = await abortWorkspaceImport({ headers, path });
    assert.deepEqual(removed.data, { removed: true });
    const repeated = await completeWorkspaceImport({ headers, path });
    assert.equal(responseOf(repeated.response).status, 200);
    assert.deepEqual(repeated.data, {
      notes: 1,
      attachments: 0,
      skipped: { files: 0, kinds: [] },
    });
  });
}

await test('a scratch close error preserves the successful import result', async (t) => {
  const archive = storedArchive([['close-error.md', '# Close\n']]);
  const importId = await startedImport(archive.length);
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
    assert.deepEqual(await attemptObjects(importId), []);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

await test('a stale import cannot clean the archive after takeover', async (t) => {
  const name = 'stale-import-conflict.md';
  const occupied = await createFile({
    headers,
    path: { workspaceId },
    body: {
      fileId: randomUUID(),
      path: name,
      revisionId: randomUUID(),
      mutationId: randomUUID(),
      deviceId: 'integration-device',
      document: firstSave('# Existing note\n'),
    },
  });
  assert.equal(responseOf(occupied.response).status, 201);
  const archive = storedArchive([[name, '# Already imported\n']]);
  const { importId } = await stageArchive(archive);
  const key = importKey(workspaceId, accountId, importId);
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
  assert.equal(readProperty(conflict.error, 'reason'), 'import_retained');
  assert.equal(await files.size(key), archive.length);
  assert.equal(await files.declaredSize(key), archive.length);
});

await test(
  'a stale import cannot publish its copied archive after takeover',
  { timeout: 10_000 },
  async (t) => {
    const archive = storedArchive([['winner.md', '# Winner\n']]);
    const importId = await startedImport(archive.length);
    const path = { workspaceId, importId };
    assert.equal((await part(importId, 1, archive)).error, undefined);

    const copied = Promise.withResolvers<string>();
    const resume = Promise.withResolvers<void>();
    const admin = new pg.Pool({ connectionString: database.migrationUrl });
    t.after(() => admin.end());
    let copies = 0;
    t.mock.method(
      objects,
      'copy',
      async (from: string, to: string, signal?: AbortSignal) => {
        const stored = await files.copy(from, to, signal);
        if (++copies === 1) {
          copied.resolve(to);
          await resume.promise;
        }
        return stored;
      },
    );
    const read: string[] = [];
    t.mock.method(objects, 'read', (key: string, signal?: AbortSignal) => {
      read.push(key);
      return files.read(key, signal);
    });

    const stale = completeWorkspaceImport({ headers, path });
    try {
      const staleKey = await copied.promise;
      assert.equal(await files.size(staleKey), archive.length);
      const cleanup = createObjectCleanup(
        objects,
        join(storageRoot, 'tmp'),
        coordination,
      );
      await cleanup(new Date(Date.now() + 2 * 60 * 60 * 1000));
      assert.equal(await files.size(staleKey), archive.length);
      await admin.query(
        'update archive_jobs set expires_at = clock_timestamp() where account_id = $1',
        [accountId],
      );
      const winner = await completeWorkspaceImport({ headers, path });
      assert.equal(responseOf(winner.response).status, 200);
      assert.equal(winner.data?.notes, 1);
      resume.resolve();
      const refused = await stale;
      assert.equal(responseOf(refused.response).status, 503);
      assert.equal(read.length, 1);
      assert.ok(!read.includes(staleKey));
      assert.deepEqual(await attemptObjects(importId), []);
    } finally {
      resume.resolve();
      await stale.catch(() => undefined);
    }
  },
);

await test(
  'a pending archive deletion cannot remove the successor copy after a database disconnect',
  { timeout: 10_000 },
  async (t) => {
    const archive = storedArchive([['room/parts.md', '# Already imported\n']]);
    const importId = await startedImport(archive.length);
    const path = { workspaceId, importId };
    const key = importKey(workspaceId, accountId, importId);
    assert.equal((await part(importId, 1, archive)).error, undefined);

    const admin = new pg.Pool({ connectionString: database.migrationUrl });
    const deletionStarted = Promise.withResolvers<string>();
    const finishDeletion = Promise.withResolvers<void>();
    const successorReading = Promise.withResolvers<string>();
    const finishSuccessorRead = Promise.withResolvers<void>();
    let cleanupPid: number | undefined;
    t.after(async () => {
      finishDeletion.resolve();
      finishSuccessorRead.resolve();
      await admin.end();
    });
    const query: unknown = Reflect.get(pg.Client.prototype, 'query');
    assert.ok(typeof query === 'function');
    t.mock.method(
      pg.Client.prototype,
      'query',
      function (this: pg.Client, ...args: unknown[]) {
        if (
          typeof args[0] === 'string' &&
          args[0].includes('notesapp_hold_archive_job')
        ) {
          const pid = readProperty(this, 'processID');
          if (typeof pid === 'number') cleanupPid = pid;
        }
        return Reflect.apply(query, this, args);
      },
    );
    let pendingKey: string | undefined;
    t.mock.method(objects, 'remove', async (objectKey: string) => {
      if (pendingKey === undefined) {
        pendingKey = objectKey;
        deletionStarted.resolve(objectKey);
      }
      if (objectKey === pendingKey) await finishDeletion.promise;
      await files.remove(objectKey);
    });
    let reads = 0;
    t.mock.method(objects, 'read', async (objectKey: string) => {
      if (++reads === 2) {
        successorReading.resolve(objectKey);
        await finishSuccessorRead.promise;
      }
      throw Object.assign(new Error('Connection reset.'), {
        code: 'ECONNRESET',
      });
    });

    const stale = completeWorkspaceImport({
      headers,
      path,
      signal: AbortSignal.timeout(8_000),
    });
    let successor: Promise<unknown> | undefined;
    try {
      const staleKey = await deletionStarted.promise;
      assert.ok(cleanupPid !== undefined);
      const stopped = await admin.query<{ stopped: boolean }>(
        'select pg_terminate_backend($1, 4000) as stopped',
        [cleanupPid],
      );
      assert.equal(stopped.rows[0]?.stopped, true);
      await admin.query(
        'update archive_jobs set expires_at = clock_timestamp() where account_id = $1',
        [accountId],
      );

      const completing = completeWorkspaceImport({ headers, path });
      successor = completing;
      const successorKey = await successorReading.promise;
      assert.notEqual(successorKey, staleKey);
      assert.equal(await files.size(successorKey), archive.length);

      finishDeletion.resolve();
      const prior = await stale;
      assert.equal(responseOf(prior.response).status, 503);
      assert.equal(await files.size(staleKey), null);
      assert.equal(await files.size(successorKey), archive.length);

      finishSuccessorRead.resolve();
      const retryable = await completing;
      assert.equal(responseOf(retryable.response).status, 503);
      assert.equal(
        readProperty(retryable.error, 'code'),
        'storage_unavailable',
      );
      assert.equal(await files.size(successorKey), null);
      assert.equal(await files.size(key), archive.length);
      assert.equal(await files.declaredSize(key), archive.length);

      t.mock.restoreAll();
      const aborted = await abortWorkspaceImport({ headers, path });
      assert.deepEqual(aborted.data, { removed: true });
      assert.equal(await files.size(key), null);
      assert.equal(await files.size(successorKey), null);
    } finally {
      finishDeletion.resolve();
      finishSuccessorRead.resolve();
      await stale.catch(() => undefined);
      await successor?.catch(() => undefined);
    }
  },
);

await test('a read-only transaction rejects an archive fence before querying PostgreSQL', async (t) => {
  const query = t.mock.method(pg.Client.prototype, 'query', () => {
    throw new Error('The invalid transaction reached PostgreSQL.');
  });
  const run = t.mock.fn(() => Promise.resolve());
  await assert.rejects(() => {
    const result: unknown = Reflect.apply(
      content.transact.bind(content),
      undefined,
      [
        memberActor(accountId, workspaceId),
        workspaceId,
        run,
        {
          readOnly: true,
          archiveFence: {
            id: randomUUID(),
            lost: () => {
              throw new Error('The fence is missing.');
            },
          },
        },
      ],
    );
    assert.ok(result instanceof Promise);
    return result;
  }, /An archive write fence requires a writable transaction/);
  assert.equal(query.mock.callCount(), 0);
  assert.equal(run.mock.callCount(), 0);
});

await test('a writable repeatable-read transaction can take the archive fence', async (t) => {
  const id = randomUUID();
  const result = await coordination.reserveArchiveJob(
    id,
    accountId,
    60_000,
    { account: 1, installation: 2 },
    0,
  );
  assert.equal(result.state, 'reserved');
  t.after(() => coordination.releaseArchiveJob(id));
  const seen = await content.transact(
    memberActor(accountId, workspaceId),
    workspaceId,
    (tx) => tx.role(accountId),
    {
      isolation: 'repeatable-read',
      archiveFence: {
        id,
        lost: () => {
          throw new Error('The archive lease is missing.');
        },
      },
    },
  );
  assert.equal(seen, 'owner');
});
