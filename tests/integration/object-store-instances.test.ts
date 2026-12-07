/**
 * Two server instances of one installation share the object store (record
 * 0192).
 *
 * Each pair of instances runs the whole composition of `createApp` over one
 * database, once with the file store on one shared directory and once with an
 * S3 store on a bucket of the test MinIO service. With the S3 store each
 * instance has a storage directory of its own, as two replicas have two
 * disks, so nothing passes between them on a local disk.
 *
 * An upload through one instance finalizes through the other, and an import
 * sends its parts to both.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs, { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  DeleteObjectCommand,
  ListMultipartUploadsCommand,
  ListPartsCommand,
  S3Client,
  S3ServiceException,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import {
  abortWorkspaceImport,
  completeWorkspaceImport,
  createWorkspace,
  deleteWorkspace,
  finalizeAttachment,
  getAccount,
  getAttachmentRevision,
  getReadiness,
  listFiles,
  sendWorkspaceImportPart,
  signInWithPassword,
  startWorkspaceImport,
  uploadAttachment,
} from '@notesapp/api-client';
import { importPartBytes } from '@notesapp/core';
import {
  bootstrapOwner,
  createApp,
  drainArchiveDeletes,
  loadServerConfig,
  multipartAbortDelay,
  recoverArchiveMultiparts,
} from '@notesapp/server';
import {
  accountImportPrefix,
  attachmentKey,
  createDocumentService,
  importKey,
  openCoordination,
  openFileObjectStore,
  provisionAccounts,
  provisionWorkspace,
  requiredSchemaVersion,
  runMigrations,
  testAuthPassword,
  testRuntimePassword,
  type ObjectStore,
} from '@notesapp/storage-server';
import sharp from 'sharp';
import { createDisposableDatabase, openSession } from './support/database.ts';
import { migrationsBefore } from './support/earlier-schema.ts';
import { importArchive } from './support/import.ts';
import {
  createTestBucket,
  testS3Endpoint,
  type TestBucket,
} from './support/object-store.ts';
import { storedArchive } from './support/zip.ts';

function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

/** Turns the Set-Cookie values of an answer into a Cookie request header. */
function cookieHeader(values: readonly string[]): string {
  return values
    .map((entry) => (entry.split(';')[0] ?? '').trim())
    .filter((entry) => entry !== '' && !entry.endsWith('='))
    .join('; ');
}

const earlier = await migrationsBefore('0070_archive_job_fence');
const database = await createDisposableDatabase({
  migrationsFolder: earlier.folder,
});
await earlier.remove();
const folders: string[] = [];

/** A folder that the end of the file removes. */
async function folder(name: string): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), `notesapp-${name}-`));
  folders.push(path);
  return path;
}

/** The environment of one instance. */
function environment(
  storageRoot: string,
  store: Readonly<Record<string, string>>,
): Record<string, string> {
  return {
    NOTESAPP_ORIGIN: 'http://127.0.0.1',
    NOTESAPP_DATABASE_URL: database.runtimeUrl,
    NOTESAPP_AUTH_DATABASE_URL: database.authUrl,
    NOTESAPP_STORAGE_ROOT: storageRoot,
    NOTESAPP_AUTH_SECRET: 'object-store-instances-secret-0123456789',
    NOTESAPP_LOG_LEVEL: 'silent',
    NOTESAPP_MAX_BODY_BYTES: '1048576',
    NOTESAPP_MAX_HEADER_BYTES: '16384',
    NOTESAPP_REQUEST_TIMEOUT_MS: '60000',
    ...store,
  };
}

/** One listening instance and the base address that reaches it. */
async function instance(env: Record<string, string>): Promise<{
  readonly app: Awaited<ReturnType<typeof createApp>>;
  readonly baseUrl: string;
}> {
  const app = await createApp(loadServerConfig(env));
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address: string | AddressInfo | null = app.server.address();
  if (address === null || typeof address === 'string')
    throw new Error('The test server did not bind a TCP port.');
  return { app, baseUrl: `http://127.0.0.1:${String(address.port)}` };
}

// One account signs in once. Its session lives in the database, so it opens
// every instance of the installation.
const ownerEmail = 'instances-owner@notes.invalid';
const ownerPassword = 'a-strong-instances-password';
const { accountId: ownerId } = await bootstrapOwner({
  config: loadServerConfig(environment(await folder('owner'), {})),
  email: ownerEmail,
  name: 'InstancesOwner',
  password: ownerPassword,
});

const bucket: TestBucket = await createTestBucket();
const sharedRoot = await folder('shared-store');
const fileStore = openFileObjectStore(sharedRoot);
const legacyWorkspaceId = randomUUID();
const legacyRevision = await openSession(database.runtimeUrl);
try {
  assert.deepEqual(
    await legacyRevision.query('select notesapp_schema_version() as version'),
    [{ version: 70 }],
  );
} finally {
  await legacyRevision.close();
}
await provisionWorkspace(database.migrationUrl, {
  workspaceId: legacyWorkspaceId,
  name: 'Legacy imports',
  members: [{ accountId: ownerId, role: 'owner' }],
});
const legacyImports = { filesystem: randomUUID(), s3: randomUUID() };
for (const [store, kind] of [
  [fileStore, 'filesystem'],
  [bucket.store, 's3'],
] as const) {
  // A schema 70 replica creates only the storage record and upload parts.
  const key = importKey(legacyWorkspaceId, ownerId, legacyImports[kind]);
  const archive = storedArchive([[`${kind}-legacy.md`, '# Legacy\n']]);
  await store.startUpload(key, archive.length);
  assert.equal(
    await store.writePart(key, 1, Readable.from([archive]), archive.length),
    true,
  );
}
await runMigrations({
  databaseUrl: database.migrationUrl,
  documents: createDocumentService(),
  runtimePassword: testRuntimePassword,
  authPassword: testAuthPassword,
});

const filesystem = await instance(environment(sharedRoot, {}));

const signedIn = await signInWithPassword({
  baseUrl: filesystem.baseUrl,
  headers: { origin: 'http://127.0.0.1' },
  body: { email: ownerEmail, password: ownerPassword },
});
const headers = {
  origin: 'http://127.0.0.1',
  cookie: cookieHeader(responseOf(signedIn.response).headers.getSetCookie()),
};

async function makeMultipartRetryDue(key: string): Promise<void> {
  const db = await openSession(database.migrationUrl);
  try {
    assert.deepEqual(
      await db.query(
        "update archive_multipart_retries set not_before = now() - interval '1 second' where object_key = $1 returning object_key",
        [key],
      ),
      [{ object_key: key }],
    );
  } finally {
    await db.close();
  }
}

async function recoverMultipart(workspaceId?: string): Promise<void> {
  const queue = openCoordination(database.runtimeUrl);
  const signal = AbortSignal.timeout(5_000);
  const expiresAt = performance.now() + 5_000;
  try {
    await recoverArchiveMultiparts(
      bucket.store,
      queue,
      multipartAbortDelay(60_000),
      { signal, expiresAt },
      workspaceId,
    );
    await drainArchiveDeletes(bucket.store, queue, {
      now: new Date(),
      signal,
      deadline: expiresAt,
      budgetMs: 5_000,
      multipartDelayMs: multipartAbortDelay(60_000),
      ...(workspaceId === undefined ? {} : { workspaceId }),
    });
  } finally {
    await queue.close();
  }
}

/** A new workspace of the owner, through the given instance. */
async function newWorkspace(baseUrl: string, name: string): Promise<string> {
  const created = await createWorkspace({ baseUrl, headers, body: { name } });
  assert.equal(created.error, undefined, JSON.stringify(created.error));
  return created.data?.workspaceId ?? '';
}

/** The SHA-256 digest of bytes, in lower case hexadecimal. */
function digestOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** The bytes of one attachment revision, through the given instance. */
async function attachmentBytes(
  baseUrl: string,
  workspaceId: string,
  revisionId: string,
): Promise<Buffer> {
  const read = await getAttachmentRevision({
    baseUrl,
    headers,
    path: { workspaceId, revisionId },
  });
  assert.equal(responseOf(read.response).status, 200);
  assert.ok(read.data instanceof Blob);
  return Buffer.from(await read.data.arrayBuffer());
}

/** Checks that one object store holds an object. */
async function holds(store: ObjectStore, key: string): Promise<boolean> {
  return (await store.size(key)) !== null;
}

async function testPair(pair: {
  readonly kind: ObjectStore['kind'];
  readonly one: Awaited<ReturnType<typeof instance>>;
  readonly two: Awaited<ReturnType<typeof instance>>;
  readonly store: ObjectStore;
}): Promise<void> {
  await test(`${pair.kind}: a new replica completes an upload staged on schema 70`, async () => {
    const importId = legacyImports[pair.kind];
    const answer = await completeWorkspaceImport({
      baseUrl: pair.two.baseUrl,
      headers,
      path: { workspaceId: legacyWorkspaceId, importId },
    });
    assert.equal(responseOf(answer.response).status, 200);
    assert.equal(answer.data?.notes, 1);
  });

  if (pair.kind === 'filesystem') {
    for (const [phase, code] of [
      ['directory', 'ETIMEDOUT'],
      ['entry', 'ETIMEDOUT'],
      ['directory', 'ESTALE'],
      ['entry', 'ESTALE'],
    ] as const) {
      await test(`a local ZIP ${phase} read failure (${code}) keeps the upload available for retry`, async (t) => {
        const workspaceId = await newWorkspace(
          pair.one.baseUrl,
          `ZIP ${phase} ${code}`,
        );
        const archive = storedArchive([[`${phase}.md`, '# Retry\n']]);
        const started = await startWorkspaceImport({
          baseUrl: pair.one.baseUrl,
          headers,
          path: { workspaceId },
          body: { size: archive.length },
        });
        assert.ok(started.data);
        const { importId } = started.data;
        const key = importKey(workspaceId, ownerId, importId);
        assert.equal(
          await pair.store.writePart(
            key,
            1,
            Readable.from([archive]),
            archive.length,
          ),
          true,
        );
        const failAt =
          phase === 'directory'
            ? 0
            : 30 + archive.readUInt16LE(26) + archive.readUInt16LE(28);
        const open = fs.open;
        let readFailed = false;
        t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
          const handle = await open(...args);
          if (typeof args[0] !== 'string' || !args[0].includes(`/${importId}/`))
            return handle;
          const read: unknown = Reflect.get(handle, 'read');
          assert.ok(typeof read === 'function');
          t.mock.method(handle, 'read', (...params: unknown[]) => {
            if (!readFailed && params[3] === failAt) {
              readFailed = true;
              return Promise.reject(
                Object.assign(new Error('The archive read failed.'), { code }),
              );
            }
            return Reflect.apply(read, handle, params);
          });
          return handle;
        });
        syncBuiltinESMExports();
        t.after(() => {
          t.mock.restoreAll();
          syncBuiltinESMExports();
        });
        const path = { workspaceId, importId };
        const unavailable = await completeWorkspaceImport({
          baseUrl: pair.one.baseUrl,
          headers,
          path,
        });
        assert.equal(responseOf(unavailable.response).status, 503);
        assert.ok(unavailable.response?.headers.has('retry-after'));
        assert.equal(readFailed, true);
        assert.equal(await pair.store.size(key), archive.length);
        const retried = await completeWorkspaceImport({
          baseUrl: pair.two.baseUrl,
          headers,
          path,
        });
        assert.equal(responseOf(retried.response).status, 200);
        assert.equal(retried.data?.notes, 1);
      });
    }
  }
  if (pair.kind === 's3') {
    await test('S3 multipart completion refreshes a replaced part after timing out', async (t) => {
      const workspaceId = await newWorkspace(
        pair.one.baseUrl,
        'S3 replacement',
      );
      const original = storedArchive([['part-old.md', '# Archive\n']]);
      const replacement = storedArchive([['part-new.md', '# Archive\n']]);
      assert.equal(replacement.length, original.length);
      const started = await startWorkspaceImport({
        baseUrl: pair.one.baseUrl,
        headers,
        path: { workspaceId },
        body: { size: original.length },
      });
      assert.ok(started.data);
      const { importId } = started.data;
      const key = importKey(workspaceId, ownerId, importId);
      assert.equal(
        await pair.store.writePart(
          key,
          1,
          Readable.from([original]),
          original.length,
        ),
        true,
      );
      const send: unknown = Reflect.get(S3Client.prototype, 'send');
      assert.ok(typeof send === 'function');
      let timedOut = false;
      t.mock.method(
        S3Client.prototype,
        'send',
        function (this: S3Client, ...args: unknown[]) {
          if (
            !timedOut &&
            args[0] instanceof CompleteMultipartUploadCommand &&
            args[0].input.Key === key
          ) {
            timedOut = true;
            throw new S3ServiceException({
              name: 'RequestTimeout',
              $fault: 'client',
              $metadata: { httpStatusCode: 400 },
            });
          }
          return Reflect.apply(send, this, args);
        },
      );
      const path = { workspaceId, importId };
      const unavailable = await completeWorkspaceImport({
        baseUrl: pair.one.baseUrl,
        headers,
        path,
      });
      assert.equal(responseOf(unavailable.response).status, 503);
      assert.equal(timedOut, true);
      assert.equal(
        await pair.store.writePart(
          key,
          1,
          Readable.from([replacement]),
          replacement.length,
        ),
        true,
      );
      const retried = await completeWorkspaceImport({
        baseUrl: pair.two.baseUrl,
        headers,
        path,
      });
      assert.equal(responseOf(retried.response).status, 200);
      const files = await listFiles({
        baseUrl: pair.one.baseUrl,
        headers,
        path: { workspaceId },
      });
      assert.ok(files.data?.files.some((file) => file.path === 'part-new.md'));
      assert.ok(!files.data?.files.some((file) => file.path === 'part-old.md'));
    });
  }

  await test(`${pair.kind}: rollout mode completes a legacy upload and honors new state`, async (t) => {
    const root =
      pair.kind === 'filesystem' ? sharedRoot : await folder('rollout');
    const storeEnv = pair.kind === 's3' ? bucket.environment : {};
    const legacy = await instance(
      environment(root, { ...storeEnv, NOTESAPP_ARCHIVE_INTAKE_V2: 'off' }),
    );
    t.after(() => legacy.app.close());
    const workspaceId = await newWorkspace(
      legacy.baseUrl,
      `Rollout ${pair.kind}`,
    );
    const archive = storedArchive([['legacy-rollout.md', '# Rollout\n']]);
    const started = await startWorkspaceImport({
      baseUrl: legacy.baseUrl,
      headers,
      path: { workspaceId },
      body: { size: archive.length },
    });
    assert.ok(started.data);
    const { importId } = started.data;
    const key = importKey(workspaceId, ownerId, importId);
    // Schema 70 sends a part using the original storage upload record.
    assert.equal(
      await pair.store.writePart(
        key,
        1,
        Readable.from([archive]),
        archive.length,
      ),
      true,
    );
    const path = { workspaceId, importId };
    const completed = await completeWorkspaceImport({
      baseUrl: legacy.baseUrl,
      headers,
      path,
    });
    assert.equal(responseOf(completed.response).status, 200);
    assert.equal(completed.data?.notes, 1);
    assert.equal(await pair.store.declaredSize(key), null);
    assert.equal(await pair.store.size(key), null);
    const repeated = await completeWorkspaceImport({
      baseUrl: pair.one.baseUrl,
      headers,
      path,
    });
    assert.equal(responseOf(repeated.response).status, 200);
    assert.deepEqual(repeated.data, completed.data);

    const current = await importArchive({
      headers,
      path: { workspaceId },
      body: {
        file: new Blob([
          storedArchive([['current-rollout.md', '# Current\n']]),
        ]),
      },
      route: {
        start: pair.one.baseUrl,
        part: () => legacy.baseUrl,
        complete: pair.two.baseUrl,
      },
    });
    assert.equal(responseOf(current.response).status, 200);
    assert.ok(current.importId);
    const saved = await completeWorkspaceImport({
      baseUrl: legacy.baseUrl,
      headers,
      path: { workspaceId, importId: current.importId },
    });
    assert.equal(responseOf(saved.response).status, 200);
    assert.deepEqual(saved.data, current.data);
  });

  await test(`${pair.kind}: readiness reads the object store`, async () => {
    for (const target of [pair.one, pair.two]) {
      const ready = await getReadiness({ baseUrl: target.baseUrl });
      const storage = ready.data?.checks.find(
        (check) => check.name === 'storage',
      );
      assert.equal(storage?.status, 'ok');
    }
  });

  await test(`${pair.kind}: an upload through one instance finalizes through the other`, async () => {
    const workspaceId = await newWorkspace(
      pair.one.baseUrl,
      `Upload ${pair.kind}`,
    );
    const bytes = await sharp({
      create: {
        width: 64,
        height: 48,
        channels: 3,
        background: { r: 20, g: 120, b: 220 },
      },
    })
      .png()
      .toBuffer();
    const uploaded = await uploadAttachment({
      baseUrl: pair.one.baseUrl,
      headers,
      path: { workspaceId },
      body: { file: new File([bytes], 'shared.png', { type: 'image/png' }) },
    });
    assert.equal(uploaded.error, undefined, JSON.stringify(uploaded.error));
    assert.ok(uploaded.data);
    const revisionId = randomUUID();
    const finalized = await finalizeAttachment({
      baseUrl: pair.two.baseUrl,
      headers,
      path: { workspaceId, objectId: uploaded.data.objectId },
      body: {
        fileId: randomUUID(),
        revisionId,
        path: 'attachments/shared.png',
        digest: uploaded.data.digest,
        mutationId: randomUUID(),
        deviceId: 'instances-test',
      },
    });
    assert.equal(responseOf(finalized.response).status, 200);
    assert.ok(
      await holds(pair.store, attachmentKey(workspaceId, digestOf(bytes))),
    );
    // Each instance reads the bytes of the other.
    for (const target of [pair.one, pair.two])
      assert.ok(
        (await attachmentBytes(target.baseUrl, workspaceId, revisionId)).equals(
          bytes,
        ),
      );
  });

  await test(`${pair.kind}: an import sends its parts to both instances`, async (t) => {
    if (pair.kind === 'filesystem') {
      const open = fs.open;
      t.mock.method(fs, 'open', (...args: Parameters<typeof open>) => {
        if (
          typeof args[0] === 'string' &&
          args[0].startsWith(join(sharedRoot, 'tmp', 'import-'))
        )
          throw new Error('A local import must use the archive handle.');
        return open(...args);
      });
      syncBuiltinESMExports();
      t.after(() => {
        t.mock.restoreAll();
        syncBuiltinESMExports();
      });
    }
    const workspaceId = await newWorkspace(
      pair.two.baseUrl,
      `Import ${pair.kind}`,
    );
    const picture = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 3,
        background: { r: 200, g: 40, b: 40 },
      },
    })
      .png()
      .toBuffer();
    // A file that the import leaves out makes the archive longer than one
    // part, so the archive needs two parts.
    const archive = storedArchive([
      ['notes/first.md', '# First\n\n![Picture](../attachments/pic.png)\n'],
      ['attachments/pic.png', picture],
      ['large.bin', randomBytes(importPartBytes + 1024)],
    ]);
    assert.ok(archive.length > importPartBytes);
    const imported = await importArchive({
      headers,
      path: { workspaceId },
      body: { file: new Blob([archive]) },
      route: {
        start: pair.one.baseUrl,
        part: (partNumber) =>
          partNumber % 2 === 1 ? pair.two.baseUrl : pair.one.baseUrl,
        complete: pair.two.baseUrl,
      },
    });
    assert.equal(imported.error, undefined, JSON.stringify(imported.error));
    assert.deepEqual(imported.data, {
      notes: 1,
      attachments: 1,
      skipped: { files: 1, kinds: ['bin'] },
    });
    // The image of the archive is in the store, and the other instance
    // reads it.
    const files = await listFiles({
      baseUrl: pair.one.baseUrl,
      headers,
      path: { workspaceId },
    });
    const image = files.data?.files.find(
      (file) => file.path === 'attachments/pic.png',
    );
    assert.ok(image?.headRevisionId);
    assert.ok(
      (
        await attachmentBytes(
          pair.one.baseUrl,
          workspaceId,
          image.headRevisionId,
        )
      ).equals(picture),
    );
    const { importId } = imported;
    assert.ok(importId);
    const prefix = `${accountImportPrefix(ownerId)}${workspaceId}/`;
    const staged: string[] = [];
    for await (const object of pair.store.list(prefix)) staged.push(object.key);
    assert.deepEqual(staged, []);
    assert.equal(
      await pair.store.declaredSize(importKey(workspaceId, ownerId, importId)),
      null,
    );
    // Both instances can repeat completion after the stored upload is removed.
    for (const target of [pair.one, pair.two]) {
      const repeated: Awaited<ReturnType<typeof completeWorkspaceImport>> =
        await completeWorkspaceImport({
          baseUrl: target.baseUrl,
          headers,
          path: { workspaceId, importId },
        });
      assert.equal(responseOf(repeated.response).status, 200);
      assert.deepEqual(repeated.data, imported.data);
    }
  });

  await test(`${pair.kind}: starts at once on both instances leave one open import`, async () => {
    // Codex review of PR 288. Two starts of one account that ran at once
    // both removed the earlier imports before either opened its own, so
    // both stayed open and the account held more than one import.
    const workspaceId = await newWorkspace(
      pair.one.baseUrl,
      `Starts ${pair.kind}`,
    );
    const accountId =
      (await getAccount({ baseUrl: pair.one.baseUrl, headers })).data
        ?.accountId ?? '';
    const answers = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        startWorkspaceImport({
          baseUrl: index % 2 === 0 ? pair.one.baseUrl : pair.two.baseUrl,
          headers,
          path: { workspaceId },
          body: { size: 10 },
        }),
      ),
    );
    for (const answer of answers)
      assert.equal(answer.error, undefined, JSON.stringify(answer.error));
    if (pair.kind === 's3') {
      const db = await openSession(database.migrationUrl);
      try {
        const retired = await db.query<{ import_id: string }>(
          'select import_id from archive_import_uploads where workspace_id = $1 and account_id = $2 and closed',
          [workspaceId, accountId],
        );
        assert.equal(retired.length, answers.length - 1);
        for (const { import_id: importId } of retired)
          await makeMultipartRetryDue(
            importKey(workspaceId, accountId, importId),
          );
        await recoverMultipart(workspaceId);
      } finally {
        await db.close();
      }
    }
    const open: string[] = [];
    for await (const upload of pair.store.listUploads(
      `${accountImportPrefix(accountId)}${workspaceId}/`,
    ))
      open.push(upload.key);
    assert.equal(open.length, 1, open.join(', '));
  });
}

// The S3 cases need no connection from the filesystem replicas.
try {
  const peer = await instance(environment(sharedRoot, {}));
  try {
    await testPair({
      kind: 'filesystem',
      one: filesystem,
      two: peer,
      store: fileStore,
    });
  } finally {
    await peer.app.close();
  }
} finally {
  await filesystem.app.close();
  fileStore.close();
}

const s3 = await instance(
  environment(await folder('replica-one'), bucket.environment),
);
const s3Peer = await instance(
  environment(await folder('replica-two'), bucket.environment),
);
try {
  await testPair({ kind: 's3', one: s3, two: s3Peer, store: bucket.store });
} finally {
  await s3Peer.app.close();
}

await test('S3 readiness names missing permission to list multipart uploads', async (t) => {
  const send: unknown = Reflect.get(S3Client.prototype, 'send');
  assert.ok(typeof send === 'function');
  t.mock.method(
    S3Client.prototype,
    'send',
    function (this: S3Client, ...args: unknown[]) {
      if (args[0] instanceof ListMultipartUploadsCommand)
        return Promise.reject(
          new S3ServiceException({
            name: 'AccessDenied',
            $fault: 'client',
            $metadata: { httpStatusCode: 403 },
          }),
        );
      return Reflect.apply(send, this, args);
    },
  );
  assert.equal(await bucket.store.probe(), true);
  const target = await instance(
    environment(await folder('s3-denied-listing'), bucket.environment),
  );
  t.after(() => target.app.close());
  const ready = await getReadiness({ baseUrl: target.baseUrl });
  assert.equal(responseOf(ready.response).status, 503);
  assert.equal(ready.error?.code, 'not_ready');
  assert.equal(
    ready.error?.detail,
    'Degraded checks: s3_list_multipart_uploads_permission.',
  );
});

await test(
  'server shutdown cancels a stalled S3 delete and leaves it in the outbox',
  { timeout: 8_000 },
  async (t) => {
    const coordination = openCoordination(database.runtimeUrl, {
      archiveInactivityCleanup: true,
    });
    t.after(() => coordination.close());
    const importId = randomUUID();
    const key = importKey(legacyWorkspaceId, ownerId, importId);
    const now = new Date();
    await coordination.queueExpiredArchiveIntakes(
      [
        {
          workspaceId: legacyWorkspaceId,
          accountId: ownerId,
          importId,
          observedAt: new Date(now.getTime() - 26 * 60 * 60_000),
          activityVerified: true,
        },
      ],
      now,
      new Date(now.getTime() - 25 * 60 * 60_000),
    );
    let tick: (() => void) | undefined;
    const interval = globalThis.setInterval;
    const intervalMock = t.mock.method(
      globalThis,
      'setInterval',
      (...[callback, ms, ...args]: Parameters<typeof interval>) => {
        if (ms === 60 * 60_000) tick = () => callback(...args);
        return interval(callback, ms, ...args);
      },
    );
    const entered = Promise.withResolvers<void>();
    const disconnected = Promise.withResolvers<void>();
    const storage = createServer((request, response) => {
      if (request.method === 'DELETE' && request.url?.includes(key)) {
        response.once('close', () => disconnected.resolve());
        entered.resolve();
        return;
      }
      if (request.method === 'GET' && request.url?.includes('uploads=')) {
        response.writeHead(200, { 'content-type': 'application/xml' });
        response.end(
          '<ListMultipartUploadsResult><IsTruncated>false</IsTruncated></ListMultipartUploadsResult>',
        );
        return;
      }
      response.writeHead(404, { 'content-type': 'application/xml' });
      response.end('<Error><Code>NoSuchKey</Code></Error>');
    });
    await new Promise<void>((resolve) =>
      storage.listen(0, '127.0.0.1', resolve),
    );
    t.after(async () => {
      storage.closeAllConnections();
      await new Promise<void>((resolve) => storage.close(() => resolve()));
    });
    const address = storage.address();
    assert.ok(address && typeof address === 'object');
    const target = await instance(
      environment(await folder('s3-shutdown'), {
        ...bucket.environment,
        NOTESAPP_S3_ENDPOINT: `http://127.0.0.1:${String(address.port)}`,
        NOTESAPP_ARCHIVE_INACTIVITY_CLEANUP: 'on',
      }),
    );
    intervalMock.mock.restore();
    const send: unknown = Reflect.get(S3Client.prototype, 'send');
    const destroy: unknown = Reflect.get(S3Client.prototype, 'destroy');
    assert.ok(typeof send === 'function');
    assert.ok(typeof destroy === 'function');
    let abortSignal: AbortSignal | undefined;
    let deleteSettled = false;
    let settledAtDestroy: boolean | undefined;
    t.mock.method(
      S3Client.prototype,
      'send',
      function (this: S3Client, ...args: unknown[]) {
        const [command, options] = args;
        if (
          !(command instanceof DeleteObjectCommand) ||
          !command.input.Key?.startsWith(key)
        )
          return Reflect.apply(send, this, args);
        if (
          options &&
          typeof options === 'object' &&
          'abortSignal' in options &&
          options.abortSignal instanceof AbortSignal
        )
          abortSignal = options.abortSignal;
        const result: unknown = Reflect.apply(send, this, args);
        assert.ok(result instanceof Promise);
        return result.finally(() => {
          deleteSettled = true;
        });
      },
    );
    t.mock.method(S3Client.prototype, 'destroy', function (this: S3Client) {
      if (abortSignal) settledAtDestroy = deleteSettled;
      return Reflect.apply(destroy, this, []);
    });
    let closing: Promise<void> | undefined;
    try {
      assert.ok(tick);
      const queued = await coordination.dueArchiveDeletes(new Date());
      assert.ok(
        queued.some((entry) => entry.key === key && entry.action === 'session'),
      );
      tick();
      await Promise.race([
        entered.promise,
        delay(3_000, undefined, { ref: false }).then(() =>
          assert.fail('The queued S3 delete did not start.'),
        ),
      ]);
      closing = target.app.close();
      await Promise.race([
        Promise.all([closing, disconnected.promise]),
        delay(500).then(() =>
          assert.fail('Shutdown waited for the stalled S3 delete.'),
        ),
      ]);
      assert.equal(abortSignal?.aborted, true);
      assert.equal(settledAtDestroy, true);
      assert.ok(
        (
          await coordination.dueArchiveDeletes(
            new Date(now.getTime() + 2 * 60 * 60_000),
          )
        ).some((entry) => entry.key === key),
      );
    } finally {
      storage.closeAllConnections();
      await (closing ?? target.app.close());
    }
  },
);

await test('a legacy completion refusal aborts multipart storage before deleting its marker', async (t) => {
  const target = await instance(
    environment(await folder('legacy-refusal'), {
      ...bucket.environment,
      NOTESAPP_ARCHIVE_INTAKE_V2: 'off',
    }),
  );
  t.after(() => target.app.close());
  const workspaceId = await newWorkspace(
    target.baseUrl,
    'Legacy refusal order',
  );
  const importId = randomUUID();
  const key = importKey(workspaceId, ownerId, importId);
  const size = importPartBytes;
  await bucket.store.startUpload(key, size * 2);
  assert.equal(
    await bucket.store.writePart(
      key,
      1,
      Readable.from([Buffer.alloc(size)]),
      size,
    ),
    true,
  );
  assert.equal((await bucket.uploadsOf(key)).length, 1);
  const calls: string[] = [];
  const send: unknown = Reflect.get(S3Client.prototype, 'send');
  assert.ok(typeof send === 'function');
  t.mock.method(
    S3Client.prototype,
    'send',
    function (this: S3Client, ...args: unknown[]) {
      const [command] = args;
      if (
        command instanceof AbortMultipartUploadCommand &&
        command.input.Key === key
      )
        calls.push('abort');
      if (
        command instanceof DeleteObjectCommand &&
        command.input.Key === `${key}.upload`
      )
        calls.push('marker');
      return Reflect.apply(send, this, args);
    },
  );
  const refused = await completeWorkspaceImport({
    baseUrl: target.baseUrl,
    headers,
    path: { workspaceId, importId },
  });
  assert.equal(responseOf(refused.response).status, 422);
  assert.deepEqual(calls, []);
  assert.equal((await bucket.store.uploadSession(key)) !== null, true);
  await makeMultipartRetryDue(key);
  await recoverMultipart(workspaceId);
  assert.deepEqual(calls.slice(0, 2), ['abort', 'marker']);
  assert.equal(await bucket.store.declaredSize(key), null);
  assert.deepEqual(await bucket.uploadsOf(key), []);
});

await test('cancel aborts the recorded multipart session even when its S3 marker is gone', async () => {
  const target = s3;
  const workspaceId = await newWorkspace(
    target.baseUrl,
    'Cancel without marker',
  );
  const started = await startWorkspaceImport({
    baseUrl: target.baseUrl,
    headers,
    path: { workspaceId },
    body: { size: 1 },
  });
  assert.equal(responseOf(started.response).status, 201);
  assert.ok(started.data);
  const path = { workspaceId, importId: started.data.importId };
  const key = importKey(workspaceId, ownerId, path.importId);
  assert.equal((await bucket.uploadsOf(key)).length, 1);
  await bucket.store.removeUploadMarker(key);
  const cancelled = await abortWorkspaceImport({
    baseUrl: target.baseUrl,
    headers,
    path,
  });
  assert.equal(responseOf(cancelled.response).status, 503);
  assert.equal((await bucket.uploadsOf(key)).length, 1);
  await makeMultipartRetryDue(key);
  const retried = await abortWorkspaceImport({
    baseUrl: target.baseUrl,
    headers,
    path,
  });
  assert.equal(responseOf(retried.response).status, 200);
  assert.deepEqual(await bucket.uploadsOf(key), []);
  const repeated = await abortWorkspaceImport({
    baseUrl: target.baseUrl,
    headers,
    path,
  });
  assert.equal(
    responseOf(repeated.response).status,
    200,
    JSON.stringify(repeated.error),
  );
});

await test('the multipart scan leaves a reversible retirement out of the retry queue', async (t) => {
  const workspaceId = await newWorkspace(s3.baseUrl, 'Reversible retirement');
  const db = await openSession(database.migrationUrl);
  t.after(() => db.close());
  const coordination = openCoordination(database.runtimeUrl);
  t.after(() => coordination.close());
  const observedAt = new Date(Date.now() - 2 * 86_400_000);
  const entries = [
    { importId: randomUUID(), sessionId: 'recoverable', claimed: false },
    { importId: randomUUID(), sessionId: 'claimed', claimed: true },
  ].map((entry) => ({
    ...entry,
    key: importKey(workspaceId, ownerId, entry.importId),
  }));
  for (const entry of entries) {
    await db.query(
      'insert into archive_import_uploads (workspace_id, account_id, import_id, session_id, closed) values ($1, $2, $3, $4, true)',
      [workspaceId, ownerId, entry.importId, entry.sessionId],
    );
    await db.query(
      `insert into archive_import_deletes (workspace_id, account_id, object_key, action, session_id, due_at,
         retirement_observed_at, retirement_had_upload, retirement_delete_started)
       values ($1, $2, $3, 'session', $4, now(), $5, true, $6)`,
      [
        workspaceId,
        ownerId,
        entry.key,
        entry.sessionId,
        observedAt,
        entry.claimed,
      ],
    );
  }
  await db.query(
    "update archive_multipart_scans set ready_at = now() - interval '1 hour' where scope = 'all'",
  );
  const deadline = {
    signal: AbortSignal.timeout(3_000),
    expiresAt: performance.now() + 3_000,
  };
  const scan = await coordination.archiveMultipart.nextScan(
    undefined,
    deadline,
  );
  assert.equal(scan?.scope, 'all');
  assert.ok(scan);
  await coordination.archiveMultipart.savePage(
    scan,
    entries,
    null,
    0,
    deadline,
  );
  const reopen = entries[0];
  assert.ok(reopen);
  assert.equal(
    await coordination.preserveArchiveIntake(
      { key: reopen.key, action: 'session', retirementObservedAt: observedAt },
      new Date(),
      deadline,
    ),
    true,
  );
  assert.deepEqual(
    await db.query(
      'select session_id from archive_multipart_retries where workspace_id = $1',
      [workspaceId],
    ),
    [{ session_id: 'claimed' }],
  );
});

await test('failed multipart confirmations yield to later sessions', async (t) => {
  const workspaceId = await newWorkspace(s3.baseUrl, 'Fair multipart retry');
  const coordination = openCoordination(database.runtimeUrl);
  t.after(() => coordination.close());
  const deadline = {
    signal: AbortSignal.timeout(5_000),
    expiresAt: performance.now() + 5_000,
  };
  const sessions = Array.from({ length: 33 }, (_, i) => ({
    key: importKey(workspaceId, ownerId, randomUUID()),
    sessionId: String(i),
  }));
  for (const session of sessions)
    await coordination.archiveMultipart.defer(session, 0, deadline);
  const attempted: string[] = [];
  t.mock.method(
    bucket.store,
    'abortUploadSession',
    async (_key: string, sessionId: string) => {
      attempted.push(sessionId);
      if (sessionId !== '32') throw new Error('Temporary abort refusal.');
    },
  );
  let failures = 0;
  const run = () =>
    recoverArchiveMultiparts(
      bucket.store,
      coordination,
      0,
      deadline,
      workspaceId,
      () => {
        failures += 1;
      },
    );
  await run();
  assert.deepEqual(
    attempted,
    sessions.slice(0, 32).map(({ sessionId }) => sessionId),
  );
  await run();
  assert.equal(attempted[32], '32');
  assert.deepEqual(
    await coordination.archiveMultipart.read(sessions[32]?.key ?? '', deadline),
    [],
  );
  assert.ok(failures >= 32);
});

for (const pendingAborts of [1, 2])
  await test(`legacy S3 cancellation confirms the session after ${pendingAborts} early acknowledgments`, async (t) => {
    const target = s3;
    const workspaceId = await newWorkspace(
      target.baseUrl,
      'Legacy multipart cancellation',
    );
    const importId = randomUUID();
    const key = importKey(workspaceId, ownerId, importId);
    await bucket.store.startUpload(key, importPartBytes * 2);
    assert.equal(
      await bucket.store.writePart(
        key,
        1,
        Readable.from([Buffer.alloc(importPartBytes)]),
        importPartBytes,
      ),
      true,
    );
    const [sessionId] = await bucket.uploadsOf(key);
    assert.ok(sessionId);

    const send: unknown = Reflect.get(S3Client.prototype, 'send');
    assert.ok(typeof send === 'function');
    let aborts = 0;
    t.mock.method(
      S3Client.prototype,
      'send',
      function (this: S3Client, ...args: unknown[]) {
        const [command] = args;
        if (
          command instanceof AbortMultipartUploadCommand &&
          command.input.Key === key &&
          ++aborts <= pendingAborts
        )
          return Promise.resolve({ $metadata: { httpStatusCode: 204 } });
        return Reflect.apply(send, this, args);
      },
    );

    const beforeDeadline = await abortWorkspaceImport({
      baseUrl: target.baseUrl,
      headers,
      path: { workspaceId, importId },
    });
    assert.equal(responseOf(beforeDeadline.response).status, 503);
    assert.equal(aborts, 0);
    assert.equal(await bucket.store.uploadSession(key), sessionId);
    await makeMultipartRetryDue(key);
    const cancelled = await abortWorkspaceImport({
      baseUrl: target.baseUrl,
      headers,
      path: { workspaceId, importId },
    });
    if (pendingAborts === 1) {
      assert.equal(responseOf(cancelled.response).status, 200);
      assert.deepEqual(await bucket.uploadsOf(key), []);
      assert.equal(await bucket.store.uploadSession(key), null);
    } else {
      assert.equal(responseOf(cancelled.response).status, 503);
      assert.deepEqual(await bucket.uploadsOf(key), [sessionId]);
      assert.equal(await bucket.store.uploadSession(key), sessionId);
      const retried = await abortWorkspaceImport({
        baseUrl: target.baseUrl,
        headers,
        path: { workspaceId, importId },
      });
      assert.equal(responseOf(retried.response).status, 200);
      assert.deepEqual(await bucket.uploadsOf(key), []);
      assert.equal(await bucket.store.uploadSession(key), null);
    }
  });

await test('a v0.35.10 worker cannot clear recovery for a first S3 part still in flight', async (t) => {
  const target = s3;
  const workspaceId = await newWorkspace(
    target.baseUrl,
    'Mixed multipart cleanup',
  );
  const importId = randomUUID();
  const key = importKey(workspaceId, ownerId, importId);
  const size = importPartBytes;
  await bucket.store.startUpload(key, size);
  const sessionId = await bucket.store.uploadSession(key);
  assert.ok(sessionId);
  const client = new S3Client({
    ...bucket.settings,
    endpoint: testS3Endpoint,
    forcePathStyle: true,
    credentials: bucket.settings,
  });
  const legacyQueue = await openSession(database.runtimeUrl);
  const db = await openSession(database.migrationUrl);
  t.after(async () => {
    client.destroy();
    await Promise.all([db.close(), legacyQueue.close()]);
  });
  const partStarted = Promise.withResolvers<void>();
  const finishPart = Promise.withResolvers<void>();
  const send: unknown = Reflect.get(S3Client.prototype, 'send');
  assert.ok(typeof send === 'function');
  t.mock.method(
    S3Client.prototype,
    'send',
    function (this: S3Client, ...args: unknown[]) {
      const [command] = args;
      if (command instanceof UploadPartCommand && command.input.Key === key) {
        partStarted.resolve();
        return finishPart.promise.then(() => Reflect.apply(send, this, args));
      }
      if (
        command instanceof AbortMultipartUploadCommand &&
        command.input.Key === key &&
        this === client
      )
        return Promise.resolve({ $metadata: { httpStatusCode: 204 } });
      return Reflect.apply(send, this, args);
    },
  );
  const writing = bucket.store.writePart(
    key,
    1,
    Readable.from([Buffer.alloc(size)]),
    size,
  );
  try {
    await Promise.race([
      partStarted.promise,
      delay(3_000, undefined, { ref: false }).then(() =>
        assert.fail('The first part did not start.'),
      ),
    ]);
    const cancelled = await abortWorkspaceImport({
      baseUrl: target.baseUrl,
      headers,
      path: { workspaceId, importId },
    });
    assert.equal(responseOf(cancelled.response).status, 503);
    const input = {
      Bucket: bucket.settings.bucket,
      Key: key,
      UploadId: sessionId,
    };
    // A v0.35.10 worker accepts the abort acknowledgment and clears its queue.
    await client.send(new AbortMultipartUploadCommand(input));
    assert.deepEqual(
      (await client.send(new ListPartsCommand(input))).Parts ?? [],
      [],
    );
    await bucket.store.removeUploadMarker(key);
    for (const action of ['session', 'marker', 'object'])
      await legacyQueue.query(
        'select notesapp_finish_archive_import_delete($1, $2)',
        [key, action],
      );
    assert.deepEqual(
      await db.query(
        'select session_id, not_before > now() as waiting from archive_multipart_retries where object_key = $1',
        [key],
      ),
      [{ session_id: sessionId, waiting: true }],
    );
  } finally {
    finishPart.resolve();
    assert.equal(await writing, true);
  }
  assert.equal(
    (
      await client.send(
        new ListPartsCommand({
          Bucket: bucket.settings.bucket,
          Key: key,
          UploadId: sessionId,
        }),
      )
    ).Parts?.length,
    1,
  );
  await makeMultipartRetryDue(key);
  await recoverMultipart(workspaceId);
  assert.equal(await bucket.store.uploadSession(key), null);
  assert.deepEqual(await bucket.uploadsOf(key), []);

  const orphanId = randomUUID();
  const orphanKey = importKey(workspaceId, ownerId, orphanId);
  await bucket.store.startUpload(orphanKey, size);
  assert.equal(
    await bucket.store.writePart(
      orphanKey,
      1,
      Readable.from([Buffer.alloc(size)]),
      size,
    ),
    true,
  );
  const orphanSession = await bucket.store.uploadSession(orphanKey);
  await db.query(
    'insert into archive_import_uploads (workspace_id, account_id, import_id, closed) values ($1, $2, $3, true)',
    [workspaceId, ownerId, orphanId],
  );
  await bucket.store.removeUploadMarker(orphanKey);
  assert.deepEqual(
    await db.query(
      'select session_id from archive_multipart_retries where object_key = $1',
      [orphanKey],
    ),
    [],
  );
  await db.query(
    "update archive_multipart_scans set ready_at = now() - interval '1 hour' where scope = 'all'",
  );
  await recoverMultipart();
  assert.deepEqual(
    await db.query(
      'select session_id from archive_multipart_retries where object_key = $1',
      [orphanKey],
    ),
    [{ session_id: orphanSession }],
  );
  await makeMultipartRetryDue(orphanKey);
  await recoverMultipart(workspaceId);
  assert.deepEqual(await bucket.uploadsOf(orphanKey), []);
});

await test('a deleted workspace scan resumes for a former member and keeps other workspace uploads', async (t) => {
  const target = s3;
  const workspaceId = randomUUID();
  const editorId = randomUUID();
  await provisionAccounts(database.migrationUrl, [editorId]);
  await provisionWorkspace(database.migrationUrl, {
    workspaceId,
    name: 'Legacy workspace removal',
    members: [
      { accountId: ownerId, role: 'owner' },
      { accountId: editorId, role: 'editor' },
    ],
  });
  const keptWorkspace = await newWorkspace(
    target.baseUrl,
    'Other archive workspace',
  );
  const key = importKey(workspaceId, editorId, randomUUID());
  const kept = importKey(keptWorkspace, ownerId, randomUUID());
  await bucket.store.startUpload(kept, importPartBytes * 2);
  await bucket.store.startUpload(key, importPartBytes * 2);
  assert.equal(
    await bucket.store.writePart(
      key,
      1,
      Readable.from([Buffer.alloc(importPartBytes)]),
      importPartBytes,
    ),
    true,
  );
  assert.equal((await bucket.uploadsOf(key)).length, 1);
  const db = await openSession(database.migrationUrl);
  t.after(() => db.close());
  await db.query(
    'delete from memberships where workspace_id = $1 and account_id = $2',
    [workspaceId, editorId],
  );

  const send: unknown = Reflect.get(S3Client.prototype, 'send');
  assert.ok(typeof send === 'function');
  const cursor = 'staging/archive-scan-test';
  const markers: (string | undefined)[] = [];
  const listing = t.mock.method(
    S3Client.prototype,
    'send',
    function (this: S3Client, ...args: unknown[]) {
      const [command] = args;
      if (
        command instanceof ListMultipartUploadsCommand &&
        command.input.Prefix === undefined
      ) {
        markers.push(command.input.KeyMarker);
        if (command.input.KeyMarker === undefined)
          return Promise.resolve({
            IsTruncated: true,
            NextKeyMarker: cursor,
            NextUploadIdMarker: 'prior-page',
          });
        assert.equal(command.input.KeyMarker, cursor);
        assert.equal(command.input.UploadIdMarker, 'prior-page');
        return Reflect.apply(send, this, [
          new ListMultipartUploadsCommand({ Bucket: command.input.Bucket }),
          args[1],
        ]);
      }
      return Reflect.apply(send, this, args);
    },
  );

  const deleted = await deleteWorkspace({
    baseUrl: target.baseUrl,
    headers,
    path: { workspaceId },
  });
  assert.equal(responseOf(deleted.response).status, 200);
  assert.deepEqual(markers, [undefined]);
  assert.equal((await bucket.uploadsOf(key)).length, 1);
  assert.deepEqual(
    await db.query(
      'select key_marker, upload_id_marker from archive_multipart_scans where scope = $1',
      [workspaceId],
    ),
    [{ key_marker: cursor, upload_id_marker: 'prior-page' }],
  );
  await recoverMultipart(workspaceId);
  assert.deepEqual(markers, [undefined, cursor]);
  listing.mock.restore();
  await makeMultipartRetryDue(key);
  await recoverMultipart(workspaceId);
  assert.deepEqual(await bucket.uploadsOf(key), []);
  assert.equal(await bucket.store.uploadSession(key), null);
  assert.equal((await bucket.uploadsOf(kept)).length, 1);
});

// Set NOTESAPP_TEST_ROLLOUT_NETWORK to the network of the local Compose test stack.
const rolloutNetwork = process.env.NOTESAPP_TEST_ROLLOUT_NETWORK;
await test(
  'the v0.35.10 image serves archive requests on the current schema',
  {
    skip:
      rolloutNetwork === undefined
        ? 'Requires the local rollout test network'
        : false,
    timeout: 75_000,
  },
  async (t) => {
    assert.ok(rolloutNetwork);
    const docker = promisify(execFile);
    const container = `notesapp-test-v03510-${randomUUID()}`;
    const image =
      'ghcr.io/tidynotebook/tidynotebook:0.35.10@sha256:4c391dbb6f90948bce8ec4358d437ed1f9243f69537f73a4ae53496e52ae6eb6';
    const inDocker = (url: string) => {
      const local = new URL(url);
      local.hostname = 'postgres';
      local.port = '5432';
      return local.href;
    };
    const env = environment('/var/lib/notesapp', {
      ...bucket.environment,
      NOTESAPP_S3_ENDPOINT: 'http://minio:9000',
      NOTESAPP_DATABASE_URL: inDocker(database.runtimeUrl),
      NOTESAPP_AUTH_DATABASE_URL: inDocker(database.authUrl),
      NOTESAPP_ARCHIVE_INTAKE_V2: 'off',
    });
    t.after(() =>
      docker('docker', ['rm', '-f', container], { timeout: 10_000 }).catch(
        (error: unknown) => {
          if (
            !(error instanceof Error) ||
            !error.message.includes('No such container')
          )
            throw error;
        },
      ),
    );
    await docker(
      'docker',
      [
        'run',
        '--detach',
        '--name',
        container,
        '--network',
        rolloutNetwork,
        '--publish',
        '127.0.0.1::3000',
        '--tmpfs',
        '/var/lib/notesapp:uid=10001,gid=10001',
        '--entrypoint',
        '/app/entrypoint.sh',
        ...Object.entries(env).flatMap(([key, value]) => [
          '--env',
          `${key}=${value}`,
        ]),
        image,
        'serve',
      ],
      { timeout: 30_000 },
    );
    const { stdout: address } = await docker(
      'docker',
      ['port', container, '3000/tcp'],
      { timeout: 5_000 },
    );
    assert.match(address.trim(), /^127[.]0[.]0[.]1:\d+$/);
    const baseUrl = `http://${address.trim()}`;
    const startup = AbortSignal.timeout(20_000);
    let readiness: unknown;
    try {
      for (;;) {
        const response = await getReadiness({ baseUrl, signal: startup }).catch(
          () => undefined,
        );
        readiness = response?.data ?? response?.error ?? readiness;
        if (response?.response?.ok) {
          assert.equal(
            response.data?.checks.find(({ name }) => name === 'migration')
              ?.status,
            'ok',
          );
          break;
        }
        await delay(100, undefined, { signal: startup });
      }
    } catch (error) {
      const logs = await docker('docker', ['logs', '--tail', '20', container], {
        timeout: 5_000,
      });
      throw new Error(
        `The previous image did not become ready. ${JSON.stringify(readiness)}\n${logs.stdout}${logs.stderr}`,
        { cause: error },
      );
    }
    const schema = await openSession(database.runtimeUrl);
    try {
      assert.deepEqual(
        await schema.query('select notesapp_schema_version() as version'),
        [{ version: requiredSchemaVersion }],
      );
    } finally {
      await schema.close();
    }

    const upgraded = s3.baseUrl;
    const workspaceId = await newWorkspace(
      baseUrl,
      'Core rollout compatibility',
    );
    const archive = new Blob([
      storedArchive([['rollback.md', '# Rollback\n']]),
    ]);
    const migratedImport = await importArchive({
      headers,
      path: { workspaceId },
      body: { file: archive },
      route: { start: baseUrl, part: () => baseUrl, complete: upgraded },
    });
    assert.equal(responseOf(migratedImport.response).status, 200);
    assert.equal(migratedImport.data?.notes, 1);
    assert.ok(migratedImport.importId);
    const replay = await completeWorkspaceImport({
      baseUrl,
      headers,
      path: { workspaceId, importId: migratedImport.importId },
    });
    assert.equal(responseOf(replay.response).status, 200);
    assert.deepEqual(replay.data, migratedImport.data);

    const startAndWrite = async (startAt: string) => {
      const started = await startWorkspaceImport({
        baseUrl: startAt,
        headers,
        path: { workspaceId },
        body: { size: archive.size },
      });
      assert.equal(
        responseOf(started.response).status,
        201,
        JSON.stringify(started.error),
      );
      assert.ok(started.data);
      const path = { workspaceId, importId: started.data.importId };
      const sent = await sendWorkspaceImportPart({
        baseUrl,
        headers,
        path: { ...path, partNumber: 1 },
        body: archive,
      });
      assert.equal(
        responseOf(sent.response).status,
        200,
        JSON.stringify(sent.error),
      );
      return path;
    };
    const cancelledPath = await startAndWrite(upgraded);
    const cancelledKey = importKey(
      workspaceId,
      ownerId,
      cancelledPath.importId,
    );
    assert.equal((await bucket.uploadsOf(cancelledKey)).length, 1);
    const cancelled = await abortWorkspaceImport({
      baseUrl,
      headers,
      path: cancelledPath,
    });
    assert.equal(
      responseOf(cancelled.response).status,
      200,
      JSON.stringify(cancelled.error),
    );
    assert.deepEqual(await bucket.uploadsOf(cancelledKey), []);
    const closed = await completeWorkspaceImport({
      baseUrl: upgraded,
      headers,
      path: cancelledPath,
    });
    assert.equal(responseOf(closed.response).status, 404);

    const deletedPath = await startAndWrite(baseUrl);
    const deletedKey = importKey(workspaceId, ownerId, deletedPath.importId);
    assert.equal((await bucket.uploadsOf(deletedKey)).length, 1);
    const deleted = await deleteWorkspace({
      baseUrl,
      headers,
      path: { workspaceId },
    });
    assert.equal(
      responseOf(deleted.response).status,
      200,
      JSON.stringify(deleted.error),
    );
    assert.deepEqual(await bucket.uploadsOf(deletedKey), []);
  },
);

await s3.app.close();
await bucket.destroy();
for (const path of folders) await rm(path, { recursive: true, force: true });
await database.destroy();
