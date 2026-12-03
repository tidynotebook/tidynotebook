/**
 * Snapshot and incremental sync checks against a real server, a real
 * database, and real sessions.
 *
 * Every application call goes through a generated operation function. The
 * tests interleave late commits with page reads to prove that no event is
 * skipped, that pages show captured immutable revisions, and that expiry,
 * retention, version, and purge rules hold.
 */
import assert from 'node:assert/strict';
import {
  firstSave,
  saveForHead,
  useDocumentHeaders,
} from './support/documents.ts';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  commitChangeset,
  createTask,
  updateTask,
  listTasks,
  getTask,
  completeTask,
  emptyTaskTrash,
  reopenTask,
  trashTask,
  restoreTask,
  purgeTask,
  listCompletions,
  countTasks,
  configureClient,
  createFile,
  getAccount,
  getChanges,
  getRevision,
  getSnapshotPage,
  listHistory,
  listWorkspaces,
  purgeFiles,
  signInWithPassword,
  startSnapshot,
  updateFile,
} from '@notesapp/api-client';
import {
  maxFilesPerChangeset,
  syncMaxLimit,
  startSnapshot as capture,
  getSnapshotPage as readPage,
} from '@notesapp/core';
import {
  bootstrapOwner,
  createAuth,
  createAuthPool,
  createAuthProtocol,
  createHandlers,
  createIdentityAdapter,
  createSyncCleanup,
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
} from '@notesapp/storage-server';
import {
  createDisposableDatabase,
  openSession,
  testActor,
} from './support/database.ts';
import { startTestServer } from './support/server.ts';

/** Reads one property of an unknown value without asserting its shape. */
function readProperty(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  return Object.fromEntries(Object.entries(value))[key];
}

/** The HTTP response of a generated call, or a clear test failure. */
function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

/** The stable application error code of a failed generated call. */
function problemCode(error: unknown): string {
  const code = readProperty(error, 'code');
  return typeof code === 'string' ? code : '';
}

/** Turns the Set-Cookie values of an answer into a Cookie request header. */
function cookieHeader(values: readonly string[]): string {
  return values
    .map((entry) => (entry.split(';')[0] ?? '').trim())
    .filter((entry) => entry !== '' && !entry.endsWith('='))
    .join('; ');
}

/** The headers of a browser request. A write also names the origin. */
function browser(cookie: string): Record<string, string> {
  return { origin: 'http://127.0.0.1', cookie };
}

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'notesapp-snapshots-test-'));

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

/** The environment of this test deployment. */
function environment(): Record<string, string> {
  return {
    NOTESAPP_ORIGIN: 'http://127.0.0.1',
    NOTESAPP_DATABASE_URL: database.runtimeUrl,
    NOTESAPP_AUTH_DATABASE_URL: database.authUrl,
    NOTESAPP_STORAGE_ROOT: storageRoot,
    NOTESAPP_AUTH_SECRET: 'snapshots-test-secret-value-0123456789ab',
    NOTESAPP_ADDITIONAL_ORIGINS: 'http://localhost',
    NOTESAPP_LOG_LEVEL: 'error',
    NOTESAPP_MAX_BODY_BYTES: '8388608',
    NOTESAPP_MAX_HEADER_BYTES: '16384',
    NOTESAPP_REQUEST_TIMEOUT_MS: '60000',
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
const server = await startTestServer({
  environment: environment(),
  handlers: (value) =>
    createHandlers(value, undefined, {
      store: identity,
      content,
      attachments,
    }),
  identity: adapter.resolver,
  protocols: [createAuthProtocol(config, auth.auth)],
});
configureClient(server.baseUrl, undefined);

const ownerEmail = 'snapshots-owner@notes.invalid';
const ownerPassword = 'owner-password-123456';
await bootstrapOwner({
  config,
  email: ownerEmail,
  name: 'Snapshots Owner',
  password: ownerPassword,
});

const ownerSignedIn = await signInWithPassword({
  headers: { origin: 'http://127.0.0.1' },
  body: { email: ownerEmail, password: ownerPassword },
});
const ownerCookie = cookieHeader(
  responseOf(ownerSignedIn.response).headers.getSetCookie(),
);
assert.ok(ownerCookie.length > 0, 'the test needs an owner session cookie');

useDocumentHeaders(browser(ownerCookie));
const account = await getAccount({ headers: browser(ownerCookie) });
const ownerAccountId = account.data?.accountId ?? '';
assert.match(ownerAccountId, /^[0-9a-f-]{36}$/);

const listed = await listWorkspaces({ headers: browser(ownerCookie) });
const workspaceId = listed.data?.workspaces[0]?.workspaceId ?? '';
assert.match(workspaceId, /^[0-9a-f-]{36}$/);

/** The client identifiers that every write carries. */
function mutationIds(): {
  revisionId: string;
  mutationId: string;
  deviceId: string;
  clientTime: string;
} {
  return {
    revisionId: randomUUID(),
    mutationId: randomUUID(),
    deviceId: 'integration-device',
    clientTime: new Date().toISOString(),
  };
}

/** Creates one note file and returns its identifiers and entity tag. */
async function newFile(
  path: string,
  text = `# ${path}\n`,
  cookie = ownerCookie,
): Promise<{ fileId: string; revisionId: string; tag: string }> {
  const fileId = randomUUID();
  const ids = mutationIds();
  const created = await createFile({
    headers: browser(cookie),
    path: { workspaceId },
    body: {
      fileId,
      path,
      document: firstSave(text),
      revisionId: ids.revisionId,
      mutationId: ids.mutationId,
      deviceId: ids.deviceId,
    },
  });
  assert.equal(created.error, undefined, JSON.stringify(created.error));
  const response = responseOf(created.response);
  assert.equal(response.status, 201);
  return {
    fileId,
    revisionId: created.data?.revision.revisionId ?? '',
    tag: response.headers.get('etag') ?? '',
  };
}

/** Backdates snapshot expiry rows through the migration role connection. */
async function expireSnapshots(): Promise<void> {
  const session = await openSession(database.migrationUrl);
  try {
    await session.query(
      "update snapshots set expires_at = now() - interval '1 minute'",
    );
  } finally {
    await session.close();
  }
}

/** The captured files of the first snapshot and their revision texts. */
const captured = new Map<string, { revisionId: string; text: string }>();
let snapshotToken = '';
let snapshotCursor = '';

await test('startSnapshot captures files with immutable revision identifiers', async () => {
  const first = await newFile('sync-first.md', '# First\n');
  const second = await newFile('sync-second.md', '# Second\n');
  const third = await newFile('sync-third.md', '# Third\n');
  captured.set(first.fileId, {
    revisionId: first.revisionId,
    text: '# First\n',
  });
  captured.set(second.fileId, {
    revisionId: second.revisionId,
    text: '# Second\n',
  });
  captured.set(third.fileId, {
    revisionId: third.revisionId,
    text: '# Third\n',
  });

  const started = await startSnapshot({
    headers: browser(ownerCookie),
    path: { workspaceId },
    body: { syncVersion: 1 },
  });
  assert.equal(started.error, undefined, JSON.stringify(started.error));
  assert.equal(responseOf(started.response).status, 200);
  snapshotToken = started.data?.token ?? '';
  snapshotCursor = started.data?.cursor ?? '';
  const expectedItems = captured.size + 1;
  assert.match(snapshotToken, /^[A-Za-z0-9_-]{43}$/);
  assert.match(snapshotCursor, /^[0-9]+$/);
  assert.equal(started.data?.itemCount, expectedItems);
  assert.equal(started.data?.pageSize, 100);

  const firstPage = await getSnapshotPage({
    headers: browser(ownerCookie),
    path: { workspaceId, token: snapshotToken },
    query: { limit: 2 },
  });
  assert.equal(firstPage.error, undefined, JSON.stringify(firstPage.error));
  assert.equal(firstPage.data?.items.length, 2);
  assert.equal(firstPage.data?.nextPosition, 2);
  assert.equal(firstPage.data?.cursor, snapshotCursor);
  assert.equal(firstPage.data?.totalItems, expectedItems);

  const secondPage = await getSnapshotPage({
    headers: browser(ownerCookie),
    path: { workspaceId, token: snapshotToken },
    query: { position: 2 },
  });
  assert.equal(secondPage.error, undefined, JSON.stringify(secondPage.error));
  assert.equal(secondPage.data?.items.length, 2);
  assert.equal(secondPage.data?.nextPosition, null);
  assert.equal(secondPage.data?.position, 2);
});

await test('late commits do not change snapshot pages but appear in changes', async () => {
  const [entry] = [...captured.entries()];
  assert.ok(entry !== undefined, 'the test needs a captured file');
  const [fileId, before] = entry;
  const updatedText = '# First Updated\n';
  const ids = mutationIds();

  // Read the live head tag through the file list is not needed: update with
  // the known head revision as the precondition instead.
  const updated = await updateFile({
    headers: {
      ...browser(ownerCookie),
      'if-match': `"${before.revisionId}"`,
    },
    path: { workspaceId, fileId },
    body: {
      document: await saveForHead(workspaceId, before.revisionId, updatedText),
      revisionId: ids.revisionId,
      mutationId: ids.mutationId,
      deviceId: ids.deviceId,
    },
  });
  assert.equal(updated.error, undefined, JSON.stringify(updated.error));

  // The captured page still names the old immutable revision.
  const reread = await getSnapshotPage({
    headers: browser(ownerCookie),
    path: { workspaceId, token: snapshotToken },
    query: { limit: 500 },
  });
  assert.equal(reread.error, undefined, JSON.stringify(reread.error));
  const pinned = reread.data?.items.find(
    (item) => item.kind !== 'task' && item.fileId === fileId,
  );
  assert.ok(pinned && pinned.kind !== 'task');
  assert.equal(pinned?.revisionId, before.revisionId);

  // The pinned revision still carries the old content, not the new head.
  const pinnedRevision = await getRevision({
    headers: browser(ownerCookie),
    path: { workspaceId, revisionId: before.revisionId },
  });
  assert.equal(pinnedRevision.error, undefined);
  assert.equal(pinnedRevision.data?.text, before.text);

  // The late commit appears exactly once after the snapshot cursor.
  const changes = await getChanges({
    headers: browser(ownerCookie),
    path: { workspaceId },
    query: { cursor: snapshotCursor },
  });
  assert.equal(changes.error, undefined, JSON.stringify(changes.error));
  const rows = changes.data?.changes ?? [];
  assert.ok(rows.length >= 1, 'the late commit must appear in the stream');
  let previous = BigInt(snapshotCursor);
  for (const row of rows) {
    const at = BigInt(row.cursor);
    assert.ok(at > BigInt(snapshotCursor), 'no record may predate the cursor');
    assert.ok(at >= previous, 'records must arrive in commit order');
    previous = at;
  }
  // A record of a note states the file, its revision, and its work, so a
  // reader needs no second request to learn what changed (record 0081).
  const late = rows.find((row) => 'fileId' in row && row.fileId === fileId);
  assert.ok(late !== undefined, 'the updated file must have a change record');
  assert.equal(
    late?.kind === 'update' || late?.kind === 'document'
      ? late.revisionId
      : null,
    ids.revisionId,
  );
  assert.equal(
    late?.kind === 'update' || late?.kind === 'document' ? late.deleted : null,
    false,
  );
  snapshotCursor = changes.data?.nextCursor ?? snapshotCursor;

  // Polling at the new cursor is empty and echoes the high-water mark.
  const quiet = await getChanges({
    headers: browser(ownerCookie),
    path: { workspaceId },
    query: { cursor: snapshotCursor },
  });
  assert.equal(quiet.error, undefined, JSON.stringify(quiet.error));
  assert.deepEqual(quiet.data?.changes, []);
  assert.equal(quiet.data?.nextCursor, snapshotCursor);
});

await test('task snapshots keep only the granted areas and survive a later purge', async () => {
  const actor = testActor(ownerAccountId, [{ workspaceId, actions: ['read'] }]);
  const session = await openSession(database.runtimeUrl, ownerAccountId);
  const task = randomUUID(),
    occurrence = randomUUID(),
    reminder = randomUUID(),
    completion = randomUUID();
  const tasks = { notes: false, tasks: true },
    notes = { notes: true, tasks: false };
  try {
    await session.query(
      `insert into tasks (workspace_id,id,title,occurrence_id,position,revision,field_revisions,created_by)
      values ($1,$2,'Before capture',$3,'a',1,'{}',$4)`,
      [workspaceId, task, occurrence, ownerAccountId],
    );
    await session.query(
      "insert into task_reminders (workspace_id,task_id,id,kind,minutes) values ($1,$2,$3,'relative',10)",
      [workspaceId, task, reminder],
    );
    for (const [id, days] of [
      [completion, 1],
      [randomUUID(), 91],
    ] as const) {
      await session.query(
        `insert into task_completions (workspace_id,task_id,id,occurrence_id,completed_at,completed_by)
      values ($1,$2,$3,$4,now()-$5::integer*interval '1 day',$6)`,
        [workspaceId, task, id, randomUUID(), days, ownerAccountId],
      );
    }
    const scoped = await capture(content, actor, workspaceId, {
      syncVersion: 2,
      areas: tasks,
    });
    assert.ok(scoped.ok);
    assert.equal(scoped.value.itemCount, 1);
    const files = await capture(content, actor, workspaceId, {
      syncVersion: 2,
      areas: notes,
    });
    assert.ok(files.ok);
    const filePage = await readPage(content, actor, workspaceId, {
      areas: notes,
      token: files.value.token,
    });
    assert.ok(filePage.ok && filePage.value.items.length > 0);
    assert.ok(filePage.value.items.every((item) => item.kind !== 'task'));
    const denied = await readPage(content, actor, workspaceId, {
      areas: notes,
      token: scoped.value.token,
    });
    assert.ok(!denied.ok && denied.error.code === 'snapshot_required');
    await session.query(
      "update tasks set title='Later',trashed_at=now(),trash_token=$2 where id=$1",
      [task, randomUUID()],
    );
    await session.query('delete from tasks where id=$1', [task]);
    const page = await readPage(content, actor, workspaceId, {
      areas: tasks,
      token: scoped.value.token,
    });
    assert.ok(page.ok);
    const [item] = page.value.items;
    assert.ok(item?.kind === 'task');
    assert.equal(item.task.title, 'Before capture');
    assert.equal(item.task.trashedAt, null);
    assert.deepEqual(item.task.reminders, [
      { id: reminder, kind: 'relative', minutes: 10 },
    ]);
    assert.deepEqual(
      item.completions.map((row) => row.id),
      [completion],
    );
  } finally {
    await session.close();
  }
});

await test('an unsupported sync version is rejected without changing data', async () => {
  // The contract states versions 1 and 2, so no generated operation can send another
  // one. `app.inject` is the one way to send a request that no operation
  // expresses.
  const rejected = await server.app.inject({
    method: 'POST',
    url: `/api/workspaces/${workspaceId}/sync/snapshots`,
    headers: { ...browser(ownerCookie), 'content-type': 'application/json' },
    payload: { syncVersion: 3 },
  });
  assert.equal(rejected.statusCode, 400);
  assert.equal(problemCode(JSON.parse(rejected.body)), 'invalid_request');
});

await test('an expired snapshot requires a restart', async () => {
  await expireSnapshots();
  const reread = await getSnapshotPage({
    headers: browser(ownerCookie),
    path: { workspaceId, token: snapshotToken },
  });
  assert.equal(responseOf(reread.response).status, 410);
  assert.equal(problemCode(reread.error), 'snapshot_required');
});

await test('a purge emits a deletion and invalidates live snapshots', async () => {
  const file = await newFile('sync-purged.md', '# Purged\n');
  const started = await startSnapshot({
    headers: browser(ownerCookie),
    path: { workspaceId },
    body: { syncVersion: 1 },
  });
  assert.equal(started.error, undefined, JSON.stringify(started.error));
  const token = started.data?.token ?? '';
  const at = started.data?.cursor ?? '';
  assert.ok(token.length > 0 && at.length > 0);

  const purged = await purgeFiles({
    headers: browser(ownerCookie),
    path: { workspaceId },
    body: { mutationId: randomUUID(), fileIds: [file.fileId] },
  });
  assert.equal(purged.error, undefined, JSON.stringify(purged.error));

  const changes = await getChanges({
    headers: browser(ownerCookie),
    path: { workspaceId },
    query: { cursor: at },
  });
  assert.equal(changes.error, undefined, JSON.stringify(changes.error));
  // A permanent deletion has no revision left to name, so the feed states
  // the note itself and the reader forgets it (record 0083).
  const deletion = (changes.data?.changes ?? []).find(
    (row) => row.kind === 'purge' && row.fileId === file.fileId,
  );
  assert.ok(deletion !== undefined, 'the purge must be streamed');

  const reread = await getSnapshotPage({
    headers: browser(ownerCookie),
    path: { workspaceId, token },
  });
  assert.equal(responseOf(reread.response).status, 410);
  assert.equal(problemCode(reread.error), 'snapshot_required');
});

/** One record of the incremental feed, as the generated client reads it. */
type FeedRecord = NonNullable<
  Awaited<ReturnType<typeof getChanges>>['data']
>['changes'][number];

/** The file and the revision of one note that a changeset created. */
type CreatedNote = { readonly fileId: string; readonly revisionId: string };

/** The current high-water cursor of the workspace, from a fresh snapshot. */
async function highWater(): Promise<string> {
  const started = await startSnapshot({
    headers: browser(ownerCookie),
    path: { workspaceId },
    body: { syncVersion: 1 },
  });
  assert.equal(started.error, undefined, JSON.stringify(started.error));
  return started.data?.cursor ?? '';
}

/** Accepts one changeset that creates `count` notes under one folder. */
async function createNotes(
  folder: string,
  count: number,
): Promise<readonly CreatedNote[]> {
  const clientTime = new Date().toISOString();
  const revisions = Array.from({ length: count }, (_, index) => ({
    revisionId: randomUUID(),
    fileId: randomUUID(),
    parents: [],
    path: `${folder}/note-${String(index)}.md`,
    deleted: false,
    content: {
      kind: 'markdown' as const,
      document: firstSave(`# Note ${String(index)}\n`),
    },
    clientTime,
  }));
  const committed = await commitChangeset({
    headers: browser(ownerCookie),
    path: { workspaceId },
    body: {
      mutationId: randomUUID(),
      deviceId: 'integration-device',
      expectedHeads: Object.fromEntries(
        revisions.map((revision) => [revision.fileId, null]),
      ),
      revisions,
    },
  });
  assert.equal(committed.error, undefined, JSON.stringify(committed.error));
  return revisions.map(({ fileId, revisionId }) => ({ fileId, revisionId }));
}

/** What one feed record states, so two reads of it compare equal. */
function recordKey(record: FeedRecord): string {
  if (record.kind === 'membership') return `membership:${record.accountId}`;
  if (record.kind === 'purge') return `purge:${record.fileId}`;
  assert.ok(
    record.kind === 'update' || record.kind === 'document',
    'Version one only returns file and membership records.',
  );
  return `${record.fileId}:${record.revisionId}`;
}

/**
 * Reads every page of the feed after one cursor, the way a device does.
 *
 * It sends each `nextCursor` back until a page is empty. It returns every
 * record in order and the size of each page. A commit never spans two pages,
 * so no cursor of a page may come again in a later page.
 */
async function readFeed(
  after: string,
  limit?: number,
): Promise<{ records: readonly string[]; pageSizes: readonly number[] }> {
  const records: string[] = [];
  const pageSizes: number[] = [];
  const earlierCursors = new Set<string>();
  let cursor = after;
  for (let page = 0; page < 100; page += 1) {
    const read = await getChanges({
      headers: browser(ownerCookie),
      path: { workspaceId },
      query: limit === undefined ? { cursor } : { cursor, limit },
    });
    assert.equal(read.error, undefined, JSON.stringify(read.error));
    const rows = read.data?.changes ?? [];
    if (rows.length === 0) return { records, pageSizes };
    for (const row of rows)
      assert.ok(!earlierCursors.has(row.cursor), 'a commit spans two pages');
    for (const row of rows) earlierCursors.add(row.cursor);
    records.push(...rows.map(recordKey));
    pageSizes.push(rows.length);
    cursor = read.data?.nextCursor ?? cursor;
  }
  assert.fail('the feed did not end');
}

/** The feed key of each created note. */
function noteKeys(notes: readonly CreatedNote[]): string[] {
  return notes.map((note) => `${note.fileId}:${note.revisionId}`);
}

await test('a commit larger than the page arrives whole', async () => {
  const after = await highWater();
  const notes = await createNotes('feed-large', 5);

  const feed = await readFeed(after, 2);
  assert.deepEqual(feed.records.toSorted(), noteKeys(notes).toSorted());
  assert.deepEqual(feed.pageSizes, [5]);
});

await test('a page ends before a commit that does not fit', async () => {
  const after = await highWater();
  const first = await createNotes('feed-first', 1);
  const second = await createNotes('feed-second', 2);

  const feed = await readFeed(after, 2);
  assert.deepEqual(feed.records.slice(0, 1), noteKeys(first));
  assert.deepEqual(
    feed.records.slice(1).toSorted(),
    noteKeys(second).toSorted(),
  );
  assert.deepEqual(feed.pageSizes, [1, 2]);
});

await test('a purge of several notes arrives whole', async () => {
  const notes = await createNotes('feed-purge', 3);
  const after = await highWater();
  const purged = await purgeFiles({
    headers: browser(ownerCookie),
    path: { workspaceId },
    body: {
      mutationId: randomUUID(),
      fileIds: notes.map((note) => note.fileId),
    },
  });
  assert.equal(purged.error, undefined, JSON.stringify(purged.error));

  const feed = await readFeed(after, 2);
  assert.deepEqual(
    feed.records.toSorted(),
    notes.map((note) => `purge:${note.fileId}`).toSorted(),
  );
  assert.deepEqual(feed.pageSizes, [3]);
});

await test('concurrent commits each arrive once and whole', async () => {
  const after = await highWater();
  const batches = await Promise.all(
    [0, 1, 2, 3].map((batch) =>
      createNotes(`feed-concurrent-${String(batch)}`, 3),
    ),
  );

  const feed = await readFeed(after, 4);
  assert.deepEqual(
    feed.records.toSorted(),
    batches.flatMap(noteKeys).toSorted(),
  );
  assert.deepEqual(feed.pageSizes, [3, 3, 3, 3]);
});

await test('the largest commit arrives whole at every page size', async () => {
  const after = await highWater();
  const first = await createNotes('feed-before-largest', 1);
  const largest = await createNotes('feed-largest', maxFilesPerChangeset);
  const expected = [...noteKeys(first), ...noteKeys(largest)].toSorted();

  // A shipped device sends no limit, so it reads the default page.
  const byDefault = await readFeed(after);
  assert.deepEqual(byDefault.records.toSorted(), expected);
  assert.deepEqual(byDefault.pageSizes, [1, maxFilesPerChangeset]);

  const byLargest = await readFeed(after, syncMaxLimit);
  assert.deepEqual(byLargest.records.toSorted(), expected);
  assert.deepEqual(byLargest.pageSizes, [1, maxFilesPerChangeset]);
});

await test('a v0.29.0 reorder cannot hide a later title conflict', async () => {
  const headers = browser(ownerCookie);
  const path = { workspaceId, taskId: randomUUID() };
  const oldDevice = randomUUID();
  const otherDevice = randomUUID();
  const created = await createTask({
    headers,
    path: { workspaceId },
    body: {
      id: path.taskId,
      mutationId: randomUUID(),
      deviceId: oldDevice,
      occurrenceId: randomUUID(),
      position: 'a',
      title: 'Original title',
    },
  });
  assert.equal(created.data?.kind, 'applied', JSON.stringify(created.error));
  const reorder = await server.app.inject({
    method: 'PATCH',
    url: '/api/workspaces/' + workspaceId + '/tasks/' + path.taskId,
    headers,
    payload: {
      mutationId: randomUUID(),
      deviceId: oldDevice,
      seenRevision: 1,
      command: { kind: 'reorder', position: 'aM' },
    },
  });
  assert.equal(reorder.statusCode, 200, reorder.body);

  const afterReorder = await getTask({ headers, path });
  assert.ok(afterReorder.data?.task, JSON.stringify(afterReorder.error));
  const competing = await updateTask({
    headers,
    path,
    body: {
      mutationId: randomUUID(),
      deviceId: otherDevice,
      seenRevision: afterReorder.data.task.revision,
      command: {
        kind: 'edit',
        fields: { title: 'Title from the other device' },
      },
    },
  });
  assert.equal(
    competing.data?.kind,
    'applied',
    JSON.stringify(competing.error),
  );

  const queued = await updateTask({
    headers,
    path,
    body: {
      mutationId: randomUUID(),
      deviceId: oldDevice,
      seenRevision: 2,
      command: { kind: 'edit', fields: { title: 'Title from the old queue' } },
    },
  });
  assert.equal(queued.data?.kind, 'unchanged', JSON.stringify(queued.data));
  assert.deepEqual(queued.data.conflicts, ['title']);
  const saved = await getTask({ headers, path });
  assert.equal(saved.data?.task.title, 'Title from the other device');
  assert.equal(saved.data.task.position, 'a');
});

await test('v0.29.0 task reorder requests let the rest of the offline queue apply', async () => {
  const headers = browser(ownerCookie);
  const path = { workspaceId, taskId: randomUUID() };
  const deviceId = randomUUID();
  const mutation = () => ({ mutationId: randomUUID(), deviceId });
  const created = await createTask({
    headers,
    path: { workspaceId },
    body: {
      ...mutation(),
      id: path.taskId,
      occurrenceId: randomUUID(),
      position: 'a',
      title: 'Review the offline queue',
    },
  });
  assert.equal(created.data?.kind, 'applied', JSON.stringify(created.error));
  const saved = await getTask({ headers, path });
  const savedTask = saved.data?.task;
  assert.ok(savedTask, JSON.stringify(saved.error));
  const cursor = await highWater();
  const sendReorder = (payload: unknown) =>
    server.app.inject({
      method: 'PATCH',
      url: '/api/workspaces/' + workspaceId + '/tasks/' + path.taskId,
      headers: { ...headers, 'content-type': 'application/json' },
      payload: JSON.stringify(payload),
    });

  const first = {
    ...mutation(),
    seenRevision: 1,
    command: { kind: 'reorder', position: 'aM' },
  };
  const second = {
    ...mutation(),
    seenRevision: 2,
    command: { kind: 'reorder', position: 'aMM' },
  };
  const bad = await sendReorder({
    ...first,
    command: { ...first.command, title: 'Reject an extra field' },
  });
  assert.equal(bad.statusCode, 400, bad.body);

  for (const [payload, revision] of [
    [first, 2],
    [second, 3],
  ] as const) {
    const answer = await sendReorder(payload);
    assert.equal(answer.statusCode, 200, answer.body);
    assert.deepEqual(answer.json(), {
      kind: 'applied',
      task: { ...savedTask, revision },
      conflicts: [],
    });
  }
  const synced = await getChanges({
    headers,
    path: { workspaceId },
    query: { cursor, version: 2 },
  });
  assert.deepEqual(
    synced.data?.changes,
    [2, 3].map((revision) => ({
      kind: 'task',
      task: { ...savedTask, revision },
      cursor: (BigInt(cursor) + BigInt(revision - 1)).toString(),
    })),
  );
  const afterReorders = await highWater();
  const replay = await sendReorder(first);
  assert.equal(replay.statusCode, 200, replay.body);
  assert.deepEqual(replay.json(), {
    kind: 'applied',
    task: { ...savedTask, revision: 2 },
    conflicts: [],
  });
  const changed = await sendReorder({
    ...first,
    command: { ...first.command, position: 'b' },
  });
  assert.equal(changed.statusCode, 409, changed.body);
  assert.equal(await highWater(), afterReorders);

  const edit = (
    seenRevision: number,
    fields: { title?: string; priority?: 1 },
  ) =>
    updateTask({
      headers,
      path,
      body: { ...mutation(), seenRevision, command: { kind: 'edit', fields } },
    });
  const otherDevice = await updateTask({
    headers,
    path,
    body: {
      ...mutation(),
      deviceId: randomUUID(),
      seenRevision: 4,
      command: { kind: 'edit', fields: { title: 'Another device' } },
    },
  });
  assert.deepEqual(otherDevice.data, { kind: 'refused', reason: 'invalid' });

  const title = await edit(3, { title: 'Save the queued edit' });
  assert.equal(title.data?.kind, 'applied', JSON.stringify(title));
  const priority = await edit(4, { priority: 1 });
  assert.equal(priority.data?.kind, 'applied', JSON.stringify(priority));
  const detail = await getTask({ headers, path });
  assert.equal(detail.data?.task.position, 'a');
  assert.equal(detail.data.task.title, 'Save the queued edit');
  assert.equal(detail.data.task.priority, 1);
  assert.equal(detail.data.task.revision, 5);

  const completed = await completeTask({
    headers,
    path,
    body: {
      ...mutation(),
      seenRevision: 5,
      occurrenceId: detail.data.task.occurrenceId,
      completionId: randomUUID(),
    },
  });
  assert.equal(completed.data?.kind, 'completed', JSON.stringify(completed));
  const completedReorder = await sendReorder({
    ...mutation(),
    seenRevision: 6,
    command: first.command,
  });
  assert.equal(completedReorder.statusCode, 200, completedReorder.body);
  assert.deepEqual(completedReorder.json(), {
    kind: 'applied',
    task: { ...completed.data.task, revision: 7 },
    conflicts: [],
  });

  const trashToken = randomUUID();
  const trashed = await trashTask({
    headers,
    path,
    body: { ...mutation(), seenRevision: 7, trashToken },
  });
  assert.equal(trashed.data?.kind, 'applied', JSON.stringify(trashed));
  const trashedTask = await getTask({ headers, path });
  assert.equal(trashedTask.data?.task.trashToken, trashToken);
  const trashedReorder = await sendReorder({
    ...mutation(),
    seenRevision: 8,
    command: first.command,
  });
  assert.equal(trashedReorder.statusCode, 200, trashedReorder.body);
  assert.deepEqual(trashedReorder.json(), {
    kind: 'applied',
    task: { ...trashedTask.data.task, revision: 9 },
    conflicts: [],
  });

  const purged = await purgeTask({
    headers,
    path,
    body: { ...mutation(), seenRevision: 9 },
  });
  assert.equal(purged.data?.kind, 'purged', JSON.stringify(purged));
  const afterPurge = await highWater();
  const deletedReorder = {
    ...mutation(),
    seenRevision: 9,
    command: first.command,
  };
  for (const answer of [
    await sendReorder(deletedReorder),
    await sendReorder(deletedReorder),
  ]) {
    assert.equal(answer.statusCode, 200, answer.body);
    assert.deepEqual(answer.json(), purged.data);
  }
  assert.equal(await highWater(), afterPurge);
});

await test('task commands replay their receipts and version one passes task-only commits', async () => {
  const cursor = await highWater();
  const id = randomUUID(),
    occurrenceId = randomUUID(),
    completionId = randomUUID();
  const headers = browser(ownerCookie),
    path = { workspaceId, taskId: id };
  const ids = () => ({ mutationId: randomUUID(), deviceId: 'task-test' });
  const body = {
    ...ids(),
    id,
    occurrenceId,
    title: 'Read the agenda',
    position: 'a',
  };
  const beforeCreate = Date.now();
  const created = await createTask({ headers, path: { workspaceId }, body });
  const afterCreate = Date.now();
  assert.equal(created.error, undefined, JSON.stringify(created.error));
  assert.equal(created.data?.kind, 'applied');
  const outsideAccount = randomUUID();
  const invalidCreate = await createTask({
    headers,
    path: { workspaceId },
    body: { ...body, ...ids(), id: randomUUID(), assigneeId: outsideAccount },
  });
  assert.deepEqual(invalidCreate.data, { kind: 'refused', reason: 'invalid' });
  const invalidAssignment = await updateTask({
    headers,
    path,
    body: {
      ...ids(),
      seenRevision: 1,
      command: { kind: 'edit', fields: { assigneeId: outsideAccount } },
    },
  });
  assert.deepEqual(invalidAssignment.data, {
    kind: 'refused',
    reason: 'invalid',
  });
  const repeated = await createTask({ headers, path: { workspaceId }, body });
  assert.deepEqual(repeated.data, created.data);
  const reused = await createTask({
    headers,
    path: { workspaceId },
    body: { ...body, title: 'Different' },
  });
  assert.equal(problemCode(reused.error), 'mutation_reused');
  const title = await updateTask({
    headers,
    path,
    body: {
      ...ids(),
      seenRevision: 1,
      command: { kind: 'edit', fields: { title: 'Review the agenda' } },
    },
  });
  assert.equal(title.data?.kind, 'applied', JSON.stringify(title.error));
  const detail = await getTask({ headers, path });
  const added = Date.parse(detail.data?.task.createdAt ?? '');
  assert.ok(
    added >= beforeCreate && added <= afterCreate,
    JSON.stringify(detail),
  );
  assert.equal(Date.parse(created.data?.task?.createdAt ?? ''), added);
  const partial = await updateTask({
    headers,
    path,
    body: {
      ...ids(),
      seenRevision: 1,
      command: {
        kind: 'edit',
        fields: { title: 'Earlier title', priority: 1 },
      },
    },
  });
  assert.ok(partial.data?.kind === 'applied');
  assert.deepEqual(partial.data.conflicts, ['title']);
  const inbox = await listTasks({
    headers,
    path: { workspaceId },
    query: { list: 'inbox' },
  });
  assert.ok(
    inbox.data?.tasks.some(
      (t) =>
        t.id === id &&
        t.priority === 1 &&
        t.title === 'Review the agenda' &&
        Date.parse(t.createdAt ?? '') === added,
    ),
    JSON.stringify(inbox.error),
  );
  const count = await countTasks({ headers, path: { workspaceId } });
  assert.equal(count.data?.count, 0, JSON.stringify(count.error));
  const done = await completeTask({
    headers,
    path,
    body: { ...ids(), seenRevision: 1, occurrenceId, completionId },
  });
  assert.equal(done.data?.kind, 'completed', JSON.stringify(done.error));
  const completions = await listCompletions({ headers, path: { workspaceId } });
  assert.equal(
    completions.data?.items[0]?.completion.id,
    completionId,
    JSON.stringify(completions.error),
  );
  const late = await completeTask({
    headers,
    path,
    body: {
      ...ids(),
      seenRevision: 1,
      occurrenceId,
      completionId: randomUUID(),
    },
  });
  assert.equal(late.data?.kind, 'unchanged');
  const quiet = await getChanges({
    headers,
    path: { workspaceId },
    query: { cursor, limit: 2 },
  });
  assert.deepEqual(quiet.data?.changes, [], JSON.stringify(quiet.error));
  assert.equal(quiet.data?.nextCursor, await highWater());
  const note = await newFile('task-feed.md');
  const v1 = await getChanges({
    headers,
    path: { workspaceId },
    query: { cursor, limit: 2 },
  });
  assert.equal(v1.data?.changes.length, 1, JSON.stringify(v1.error));
  assert.equal(v1.data?.changes[0]?.kind, 'update');
  assert.equal(readProperty(v1.data?.changes[0], 'fileId'), note.fileId);
  const v2 = await getChanges({
    headers,
    path: { workspaceId },
    query: { cursor, version: 2 },
  });
  assert.deepEqual(
    v2.data?.changes.map((change) => change.kind),
    ['task', 'task', 'task', 'task', 'task_completion', 'update'],
    JSON.stringify(v2.error),
  );
  for (const change of v2.data?.changes ?? []) {
    if (change.kind === 'task')
      assert.equal(Date.parse(change.task.createdAt ?? ''), added);
  }
  const reopened = await reopenTask({
    headers,
    path,
    body: { ...ids(), seenRevision: 4, completionId },
  });
  assert.equal(reopened.data?.kind, 'reopened', JSON.stringify(reopened.error));
  const trashed = await trashTask({
    headers,
    path,
    body: { ...ids(), seenRevision: 5, trashToken: randomUUID() },
  });
  assert.equal(trashed.data?.kind, 'applied', JSON.stringify(trashed.error));
  const restored = await restoreTask({
    headers,
    path,
    body: { ...ids(), seenRevision: 6 },
  });
  assert.equal(restored.data?.kind, 'applied', JSON.stringify(restored.error));
  await trashTask({
    headers,
    path,
    body: { ...ids(), seenRevision: 7, trashToken: randomUUID() },
  });
  const stale = await emptyTaskTrash({
    headers,
    path: { workspaceId },
    body: { ...ids(), entries: [{ taskId: id, trashToken: randomUUID() }] },
  });
  assert.deepEqual(stale.data?.taskIds, [], JSON.stringify(stale.error));
  const purge = { ...ids(), seenRevision: 8 };
  const removed = await purgeTask({ headers, path, body: purge });
  assert.equal(removed.data?.kind, 'purged', JSON.stringify(removed.error));
  assert.deepEqual(
    (await purgeTask({ headers, path, body: purge })).data,
    removed.data,
  );
  assert.equal((await getTask({ headers, path })).response?.status, 404);
});

await test('change records expire after 90 days but history is preserved', async () => {
  const pinned = [...captured.values()][0];
  assert.ok(pinned !== undefined, 'the test needs a captured revision');
  const session = await openSession(database.migrationUrl);
  try {
    await session.query(
      "update sync_changes set committed_at = now() - interval '100 days'",
    );
  } finally {
    await session.close();
  }

  const cleanup = createSyncCleanup(content);
  const outcome = await cleanup(new Date());
  assert.ok(outcome.oldChanges > 0, 'old change records must be reclaimed');

  const required = await getChanges({
    headers: browser(ownerCookie),
    path: { workspaceId },
    query: { cursor: '0' },
  });
  assert.equal(responseOf(required.response).status, 410);
  assert.equal(problemCode(required.error), 'snapshot_required');

  const revision = await getRevision({
    headers: browser(ownerCookie),
    path: { workspaceId, revisionId: pinned.revisionId },
  });
  assert.equal(revision.error, undefined, JSON.stringify(revision.error));
  assert.equal(revision.data?.text, pinned.text);

  const history = await listHistory({
    headers: browser(ownerCookie),
    path: { workspaceId, fileId: [...captured.keys()][0] ?? '' },
  });
  assert.equal(history.error, undefined, JSON.stringify(history.error));
  assert.ok((history.data?.revisions.length ?? 0) >= 1);
});

// Teardown
await server.close();
await auth.close();
await authPool.end();
await attachments.close();
await content.close();
await identity.close();
await rm(storageRoot, { recursive: true, force: true });
await database.destroy();
