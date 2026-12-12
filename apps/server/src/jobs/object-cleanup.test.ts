/** Checks the daily cleanup of the object store (record 0192). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  archiveImportPrefix,
  archiveMultipartPageSize,
  importKey,
  type ArchiveIntakeCandidate,
  type MultipartCursor,
  type ObjectStore,
  type PendingUpload,
  type StoredObject,
} from '@tidynotebook/storage-server';
import { randomUUID } from 'node:crypto';
import fs, { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  setImmediate as nextTurn,
  setTimeout as delay,
} from 'node:timers/promises';
import {
  createObjectCleanup,
  objectCleanupIntervalMs,
} from './object-cleanup.ts';

const day = 24 * 60 * 60 * 1000;

await test('shutdown returns while a scratch directory read is stalled', async (t) => {
  const scratch = await mkdtemp(
    join(tmpdir(), 'tidynotebook-cleanup-stalled-'),
  );
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const reading = fs.readdir;
  t.mock.method(fs, 'readdir', async (...args: Parameters<typeof reading>) => {
    if (args[0] === scratch) {
      started.resolve();
      await release.promise;
    }
    return Reflect.apply(reading, fs, args);
  });
  syncBuiltinESMExports();
  const cleanup = createObjectCleanup(memoryStore([], []).store, scratch);
  const work = cleanup();
  try {
    await started.promise;
    assert.equal(
      await Promise.race([cleanup.close().then(() => true), delay(300, false)]),
      true,
    );
    assert.equal(await work, null);
  } finally {
    release.resolve();
    t.mock.restoreAll();
    syncBuiltinESMExports();
    await Promise.all([
      cleanup.close(),
      rm(scratch, { recursive: true, force: true }),
    ]);
  }
});

/** A store that holds listed objects and uploads in memory. */
function memoryStore(
  objects: StoredObject[],
  uploads: PendingUpload[],
): { readonly store: ObjectStore; readonly lists: () => number } {
  let lists = 0;
  const refuse = (): never => {
    throw new Error('The cleanup does not call this.');
  };
  const store: ObjectStore = {
    kind: 'filesystem',
    write: refuse,
    read: refuse,
    size: refuse,
    copy: refuse,
    promote: refuse,
    removePrefix: refuse,
    startUpload: refuse,
    declaredSize: refuse,
    writePart: refuse,
    listParts: refuse,
    lastUploadActivity: refuse,
    lastUploadPartActivity: refuse,
    completeUpload: refuse,
    uploadSession: refuse,
    abortUploadSession: refuse,
    removeUploadMarker: refuse,
    probe: refuse,
    room: refuse,
    close: () => undefined,
    async remove(key) {
      const at = objects.findIndex((item) => item.key === key);
      if (at >= 0) objects.splice(at, 1);
    },
    async abortUpload(key) {
      const at = uploads.findIndex((item) => item.key === key);
      if (at >= 0) uploads.splice(at, 1);
    },
    async *list(prefix) {
      lists += 1;
      for (const item of [...objects])
        if (item.key.startsWith(prefix)) yield item;
    },
    async *listUploads(prefix) {
      for (const item of [...uploads])
        if (item.key.startsWith(prefix)) yield item;
    },
  };
  return { store, lists: () => lists };
}

await test('the cleanup removes what waits under staging for more than a day', async () => {
  const now = new Date('2026-10-04T12:00:00Z');
  const old = new Date(now.getTime() - day - 1);
  const fresh = new Date(now.getTime() - day + 60_000);
  const objects: StoredObject[] = [
    { key: 'staging/attachments/old', modifiedAt: old },
    { key: 'staging/attachments/fresh', modifiedAt: fresh },
    { key: 'workspaces/w/attachments/kept', modifiedAt: old },
  ];
  const uploads: PendingUpload[] = [
    { key: 'staging/imports/old.zip', startedAt: old },
    { key: 'staging/imports/fresh.zip', startedAt: fresh },
  ];
  const { store } = memoryStore(objects, uploads);
  const run = createObjectCleanup(
    store,
    join(tmpdir(), 'tidynotebook-no-folder'),
  );
  assert.deepEqual(await run(now), { objects: 1, uploads: 1, files: 0 });
  assert.deepEqual(
    objects.map((item) => item.key),
    ['staging/attachments/fresh', 'workspaces/w/attachments/kept'],
  );
  assert.deepEqual(
    uploads.map((item) => item.key),
    ['staging/imports/fresh.zip'],
  );
});

await test('one process lists the store once a day, though the run is hourly', async () => {
  const { store, lists } = memoryStore([], []);
  const run = createObjectCleanup(
    store,
    join(tmpdir(), 'tidynotebook-no-folder'),
  );
  const start = new Date('2026-10-04T00:00:00Z');
  assert.notEqual(await run(start), null);
  assert.equal(lists(), 1);
  // The hourly runs of the same day list nothing.
  for (let hour = 1; hour < 24; hour += 1)
    assert.equal(
      await run(new Date(start.getTime() + hour * 60 * 60 * 1000)),
      null,
    );
  assert.equal(lists(), 1);
  assert.notEqual(
    await run(new Date(start.getTime() + objectCleanupIntervalMs)),
    null,
  );
  assert.equal(lists(), 2);
});

await test('scheduled multipart recovery scans one page per run and resumes from its saved cursor', async (t) => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', (ms: number) =>
    ms === 60_000 ? AbortSignal.abort() : timeout(ms),
  );
  const { store } = memoryStore([], []);
  const workspaceId = randomUUID();
  const accountId = randomUUID();
  const sessions = Array.from(
    { length: 4 * archiveMultipartPageSize + 1 },
    (_, index) => ({
      key: importKey(workspaceId, accountId, randomUUID()),
      sessionId: String(index),
    }),
  );
  let saved: MultipartCursor | null = null;
  let finished = false;
  const listed: (MultipartCursor | null)[] = [];
  const queued: string[] = [];
  const run = createObjectCleanup(
    {
      ...store,
      kind: 's3',
      async listArchiveMultipartPage(cursor) {
        listed.push(cursor);
        const start = cursor === null ? 0 : Number(cursor.uploadIdMarker) + 1;
        const page = sessions.slice(start, start + archiveMultipartPageSize);
        const last = page.at(-1);
        assert.ok(last);
        return {
          sessions: page,
          next:
            start + page.length < sessions.length
              ? {
                  keyMarker: last.key,
                  uploadIdMarker: last.sessionId,
                  clientOrder: true,
                }
              : null,
        };
      },
    },
    join(tmpdir(), 'tidynotebook-no-folder'),
    {
      dueArchiveDeletes: async () => [],
      withArchiveDeleteClaim: async () => assert.fail('No deletes are due.'),
      finishArchiveDelete: async () => assert.fail('No deletes are due.'),
      retryArchiveDelete: async () => assert.fail('No deletes are due.'),
      queueExpiredArchiveIntakes: async () => [],
      archiveMultipart: {
        read: async () => [],
        defer: async () =>
          assert.fail('The scanner saves sessions with the page.'),
        due: async () => [],
        recordAttempt: async () => assert.fail('No deletes are due.'),
        finish: async () => assert.fail('No deletes are due.'),
        async nextScan() {
          return finished
            ? undefined
            : {
                scope: 'all',
                version: String(listed.length),
                keyMarker: saved?.keyMarker ?? null,
                uploadIdMarker: saved?.uploadIdMarker ?? null,
                clientOrder: saved?.clientOrder === true,
              };
        },
        async savePage(_scan, page, next) {
          queued.push(...page.map(({ sessionId }) => sessionId));
          saved = next;
          finished = next === null;
        },
      },
    },
  );
  t.after(() => run.close());
  const now = new Date();
  for (let hour = 0; hour < 5; hour += 1) {
    const previous = sessions[hour * archiveMultipartPageSize - 1];
    await run(new Date(now.getTime() + hour * 60 * 60_000));
    assert.equal(listed.length, hour + 1);
    assert.deepEqual(
      listed.at(-1),
      previous
        ? {
            keyMarker: previous.key,
            uploadIdMarker: previous.sessionId,
            clientOrder: true,
          }
        : null,
    );
    assert.deepEqual(
      queued,
      sessions
        .slice(0, (hour + 1) * archiveMultipartPageSize)
        .map(({ sessionId }) => sessionId),
    );
  }
  assert.equal(finished, true);
});

await test('the intake sweep sends one record of a workspace at a time', async (t) => {
  const now = new Date();
  const old = new Date(now.getTime() - 2 * day);
  const scope = { workspaceId: randomUUID(), accountId: randomUUID() };
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const { store } = memoryStore(
    [],
    ids.map((id) => ({
      key: importKey(scope.workspaceId, scope.accountId, id),
      startedAt: old,
    })),
  );
  t.mock.method(store, 'lastUploadActivity', async () => {
    throw new Error('Activity read failed.');
  });
  let open = 0;
  let mostOpen = 0;
  const recorded: string[] = [];
  const run = createObjectCleanup(
    store,
    join(tmpdir(), 'tidynotebook-no-folder'),
    {
      async queueExpiredArchiveIntakes(entries) {
        open += 1;
        mostOpen = Math.max(mostOpen, open);
        await nextTurn();
        recorded.push(...entries.map((entry) => entry.importId));
        open -= 1;
        return [];
      },
      dueArchiveDeletes: async () => [],
      withArchiveDeleteClaim: (key, signal, run) =>
        run({
          key,
          owner: 'test',
          signal,
          assertHeld: () => signal.throwIfAborted(),
        }),
      finishArchiveDelete: async () => undefined,
      retryArchiveDelete: async () => undefined,
    },
  );
  try {
    await run(now);
    assert.deepEqual(recorded.toSorted(), ids.toSorted());
    assert.equal(mostOpen, 1);
  } finally {
    await run.close();
  }
});

await test('the intake sweep queues entries read before a listing failure', async (t) => {
  const now = new Date();
  const [workspaceId, accountId, importId] = [
    randomUUID(),
    randomUUID(),
    randomUUID(),
  ];
  const { store } = memoryStore([], []);
  t.mock.method(store, 'listUploads', async function* (prefix: string) {
    if (prefix !== archiveImportPrefix) return;
    yield { key: importKey(workspaceId, accountId, importId), startedAt: now };
    throw new Error('The second listing page failed.');
  });
  const queued: ArchiveIntakeCandidate[] = [];
  const report = t.mock.fn();
  const run = createObjectCleanup(
    store,
    join(tmpdir(), 'tidynotebook-no-folder'),
    {
      queueExpiredArchiveIntakes: async (entries) => {
        queued.push(...entries);
        return [];
      },
      dueArchiveDeletes: async () => [],
      withArchiveDeleteClaim: (key, signal, run) =>
        run({
          key,
          owner: 'test',
          signal,
          assertHeld: () => signal.throwIfAborted(),
        }),
      finishArchiveDelete: async () => undefined,
      retryArchiveDelete: async () => undefined,
    },
    report,
  );
  await run(now);
  assert.equal(report.mock.callCount(), 1);
  assert.deepEqual(queued, [
    { workspaceId, accountId, importId, observedAt: now },
  ]);
});

await test(
  'cleanup shutdown aborts a stalled read and waits for an outbox write',
  { timeout: 5_000 },
  async (t) => {
    const now = new Date();
    const old = new Date(now.getTime() - 2 * day);
    const [slow, fast] = [randomUUID(), randomUUID()];
    const scope = { workspaceId: randomUUID(), accountId: randomUUID() };
    const key = (id: string) =>
      importKey(scope.workspaceId, scope.accountId, id);
    const { store } = memoryStore(
      [],
      [slow, fast].map((id) => ({ key: key(id), startedAt: old })),
    );
    const started = Promise.withResolvers<AbortSignal>();
    const reading = Promise.withResolvers<Date>();
    const writing = Promise.withResolvers<void>();
    const written = Promise.withResolvers<void>();
    t.mock.method(
      store,
      'lastUploadActivity',
      async (objectKey: string, signal?: AbortSignal) => {
        if (objectKey !== key(slow)) return old;
        assert.ok(signal);
        started.resolve(signal);
        return reading.promise;
      },
    );
    const queued: string[] = [];
    const run = createObjectCleanup(
      store,
      join(tmpdir(), 'tidynotebook-no-folder'),
      {
        async queueExpiredArchiveIntakes(entries) {
          queued.push(...entries.map((entry) => entry.importId));
          if (entries.some((entry) => entry.importId === fast)) {
            writing.resolve();
            await written.promise;
          }
          return [];
        },
        dueArchiveDeletes: async () => [],
        withArchiveDeleteClaim: (key, signal, run) =>
          run({
            key,
            owner: 'test',
            signal,
            assertHeld: () => signal.throwIfAborted(),
          }),
        finishArchiveDelete: async () => undefined,
        retryArchiveDelete: async () => undefined,
      },
    );
    const sweep = run(now);
    try {
      const signal = await started.promise;
      await writing.promise;
      let closed = false;
      const closing = run.close().then(() => {
        closed = true;
      });
      await nextTurn();
      assert.equal(signal.aborted, true);
      assert.equal(closed, false);
      written.resolve();
      await closing;
      await sweep;
      reading.resolve(old);
      await nextTurn();
      assert.deepEqual(queued, [fast]);
    } finally {
      written.resolve();
      reading.resolve(old);
      await run.close();
    }
  },
);

await test(
  'a timed-out activity read keeps its upload slot until the read settles',
  { timeout: 5_000 },
  async (t) => {
    const now = new Date();
    const old = new Date(now.getTime() - 2 * day);
    const key = importKey(randomUUID(), randomUUID(), randomUUID());
    const { store } = memoryStore([], [{ key, startedAt: old }]);
    const result = Promise.withResolvers<Date>();
    const recorded = Promise.withResolvers<void>();
    const deadline = new AbortController();
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    let first = true;
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
      if (ms === 30_000 && first) {
        first = false;
        return deadline.signal;
      }
      if (ms !== 10_000) return timeout(ms);
      const elapsed = new AbortController();
      setImmediate(() => elapsed.abort());
      return elapsed.signal;
    });
    const activity = t.mock.method(
      store,
      'lastUploadActivity',
      () => result.promise,
    );
    const run = createObjectCleanup(
      store,
      join(tmpdir(), 'tidynotebook-no-folder'),
      {
        async queueExpiredArchiveIntakes(entries) {
          if (entries.some((entry) => entry.activityReadFailed))
            recorded.resolve();
          return [];
        },
        dueArchiveDeletes: async () => [],
        withArchiveDeleteClaim: (key, signal, run) =>
          run({
            key,
            owner: 'test',
            signal,
            assertHeld: () => signal.throwIfAborted(),
          }),
        finishArchiveDelete: async () => undefined,
        retryArchiveDelete: async () => undefined,
      },
    );
    try {
      await run(now);
      assert.equal(activity.mock.callCount(), 1);
      deadline.abort();
      await recorded.promise;
      await run(new Date(now.getTime() + 60 * 60_000));
      assert.equal(activity.mock.callCount(), 1);
      result.resolve(old);
      await nextTurn();
      await run(new Date(now.getTime() + 2 * 60 * 60_000));
      assert.equal(activity.mock.callCount(), 2);
    } finally {
      result.resolve(old);
      await run.close();
    }
  },
);

await test('the cleanup removes the files that a stopped request left behind', async () => {
  // Review of record 0192. The file store writes a file of tmp/ before it
  // moves it into place, a request inspects an upload there, and the file
  // store staged an upload there before the record. A process that stopped
  // in the middle left such a file for ever.
  const scratch = await mkdtemp(join(tmpdir(), 'tidynotebook-scratch-'));
  try {
    const now = new Date();
    const old = new Date(now.getTime() - day - 60_000);
    for (const name of [
      'object-0d5e',
      'upload-1f2a',
      '0b0f1d3e-7b8a-4c1d-9a2b-3c4d5e6f7a8b.tmp',
    ]) {
      await writeFile(join(scratch, name), 'x');
      await utimes(join(scratch, name), old, old);
    }
    await writeFile(join(scratch, 'object-fresh'), 'x');
    const { store } = memoryStore([], []);
    const run = createObjectCleanup(store, scratch);
    assert.deepEqual(await run(now), { objects: 0, uploads: 0, files: 3 });
    assert.deepEqual(await readdir(scratch), ['object-fresh']);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
