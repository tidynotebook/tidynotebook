/**
 * The contract of the object store port, against both adapters (record
 * 0192).
 *
 * One suite runs against the file store on a temporary directory and against
 * the S3 store on a bucket of the test MinIO service, so the two adapters
 * cannot drift apart.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs, {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { CompleteMultipartUploadCommand, S3Client } from '@aws-sdk/client-s3';
import {
  accountImportPrefix,
  attachmentKey,
  BodyLengthError,
  importKey,
  importAttemptKey,
  openFileObjectStore,
  openS3ObjectStore,
  probePrefix,
  removeStaleObjects,
  stagingKey,
  stagingLifetimeMs,
  workspacePrefix,
  type ObjectStore,
} from '@tidynotebook/storage-server';
import { createTestBucket } from './support/object-store.ts';

/** The smallest part before the last one that an S3 store takes. */
const minimumPartBytes = 5 * 1024 * 1024;

/** The bytes of a stream. */
async function bytesOf(stream: Readable | null): Promise<Buffer> {
  assert.ok(stream !== null, 'the store holds the object');
  const chunks: Buffer[] = [];
  for await (const chunk of stream)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(chunks);
}

/** Every key of a listing. */
async function keysOf(
  listing: AsyncIterable<{ readonly key: string }>,
): Promise<string[]> {
  const keys: string[] = [];
  for await (const item of listing) keys.push(item.key);
  return keys.sort();
}

/** A body that sends some bytes and then stops before its stated end. */
function cutBody(bytes: Buffer): Readable {
  const body = new PassThrough();
  body.write(bytes);
  setImmediate(() => body.destroy(new Error('The sender went away.')));
  return body;
}

const digest = (text: string): string =>
  createHash('sha256').update(text).digest('hex');

/** The suite of the port, for one adapter. */
async function portContract(
  t: test.TestContext,
  store: ObjectStore,
): Promise<void> {
  const workspaceId = randomUUID();

  await t.test(
    'a write reads back whole, and a second write replaces it',
    async () => {
      const key = stagingKey(randomUUID());
      assert.equal(await store.size(key), null);
      assert.equal(await store.read(key), null);
      await store.write(key, Readable.from([Buffer.from('first')]), 5);
      assert.equal(await store.size(key), 5);
      assert.equal((await bytesOf(await store.read(key))).toString(), 'first');
      await store.write(key, Readable.from([Buffer.from('second!')]), 7);
      assert.equal(
        (await bytesOf(await store.read(key))).toString(),
        'second!',
      );
      await store.remove(key);
      assert.equal(await store.size(key), null);
      // A removal of an object that is not there needs nothing.
      await store.remove(key);
    },
  );

  await t.test(
    'a body that is not its stated length leaves nothing',
    async () => {
      const short = stagingKey(randomUUID());
      await assert.rejects(
        store.write(short, Readable.from([Buffer.from('abc')]), 10),
        BodyLengthError,
      );
      assert.equal(await store.size(short), null);
      const long = stagingKey(randomUUID());
      await assert.rejects(
        store.write(long, Readable.from([Buffer.from('abcdef')]), 3),
      );
      assert.equal(await store.size(long), null);
      const cut = stagingKey(randomUUID());
      await assert.rejects(store.write(cut, cutBody(Buffer.from('ab')), 10));
      assert.equal(await store.size(cut), null);
    },
  );

  await t.test(
    'a promotion moves the staged bytes to the key of the digest',
    async () => {
      const staged = stagingKey(randomUUID());
      const finished = attachmentKey(workspaceId, digest('image one'));
      await store.write(staged, Readable.from([Buffer.from('image one')]), 9);
      assert.equal(await store.promote(staged, finished), true);
      assert.equal(await store.size(staged), null);
      assert.equal(
        (await bytesOf(await store.read(finished))).toString(),
        'image one',
      );
      // A second upload of the same bytes keeps the finished object and
      // removes its own staged copy.
      const again = stagingKey(randomUUID());
      await store.write(again, Readable.from([Buffer.from('image one')]), 9);
      assert.equal(await store.promote(again, finished), true);
      assert.equal(await store.size(again), null);
      assert.equal(await store.size(finished), 9);
      // Bytes in neither place make nothing.
      const missing = attachmentKey(workspaceId, digest('never written'));
      assert.equal(
        await store.promote(stagingKey(randomUUID()), missing),
        false,
      );
      assert.equal(await store.size(missing), null);
    },
  );

  await t.test(
    'archive generation copies survive deletion of another generation',
    async () => {
      const account = randomUUID();
      const upload = randomUUID();
      const source = importKey(workspaceId, account, upload);
      const first = importAttemptKey(
        workspaceId,
        account,
        upload,
        randomUUID(),
      );
      const second = importAttemptKey(
        workspaceId,
        account,
        upload,
        randomUUID(),
      );
      await store.write(source, Readable.from([Buffer.from('zip')]), 3);
      assert.deepEqual(await store.copy(source, first), {
        copied: true,
        settled: true,
      });
      assert.deepEqual(await store.copy(source, second), {
        copied: true,
        settled: true,
      });
      await store.remove(first);
      assert.equal((await bytesOf(await store.read(second))).toString(), 'zip');
      assert.equal((await bytesOf(await store.read(source))).toString(), 'zip');
      await store.remove(source);
      assert.deepEqual(await store.copy(source, first), {
        copied: false,
        settled: true,
      });
      await store.remove(second);
    },
  );

  await t.test(
    'a listing and a removal by prefix stay inside the prefix',
    async () => {
      const other = randomUUID();
      const mine = [
        attachmentKey(workspaceId, digest('a')),
        attachmentKey(workspaceId, digest('b')),
      ];
      const theirs = attachmentKey(other, digest('c'));
      for (const key of [...mine, theirs])
        await store.write(key, Readable.from([Buffer.from('x')]), 1);
      const listed = await keysOf(store.list(workspacePrefix(workspaceId)));
      for (const key of mine) assert.ok(listed.includes(key), key);
      assert.ok(!listed.includes(theirs));
      for await (const item of store.list(workspacePrefix(workspaceId)))
        assert.ok(item.modifiedAt.getTime() > Date.now() - 60 * 60 * 1000);
      await store.removePrefix(workspacePrefix(workspaceId));
      assert.deepEqual(
        await keysOf(store.list(workspacePrefix(workspaceId))),
        [],
      );
      assert.equal(await store.size(theirs), 1);
      await store.removePrefix(workspacePrefix(other));
    },
  );

  await t.test(
    'an upload in parts joins its parts in the order of their numbers',
    async () => {
      const key = importKey(workspaceId, randomUUID(), randomUUID());
      const first = Buffer.alloc(minimumPartBytes, 0x61);
      const last = Buffer.from('the last part');
      // No upload is open, so a part reads nothing and is refused.
      assert.equal(
        await store.writePart(key, 1, Readable.from([first]), first.length),
        false,
      );
      assert.equal(await store.listParts(key), null);
      assert.equal(await store.declaredSize(key), null);
      await store.startUpload(key, first.length + last.length);
      assert.deepEqual(await store.listParts(key), []);
      // The upload keeps the size that its start declared.
      assert.equal(await store.declaredSize(key), first.length + last.length);
      // The parts arrive out of order, and a part sent again replaces itself.
      assert.equal(
        await store.writePart(key, 2, Readable.from([Buffer.from('old')]), 3),
        true,
      );
      assert.equal(
        await store.writePart(key, 2, Readable.from([last]), last.length),
        true,
      );
      assert.equal(
        await store.writePart(key, 1, Readable.from([first]), first.length),
        true,
      );
      const activity = await store.lastUploadActivity(key);
      assert.ok(activity && activity.getTime() > Date.now() - 60_000);
      // A part that stops early is not a part.
      await assert.rejects(
        store.writePart(key, 3, cutBody(Buffer.from('x')), 9),
      );
      const parts = (await store.listParts(key)) ?? [];
      assert.deepEqual(
        parts.map(({ partNumber, size }) => ({ partNumber, size })),
        [
          { partNumber: 1, size: first.length },
          { partNumber: 2, size: last.length },
        ],
      );
      const open = await keysOf(store.listUploads('staging/'));
      assert.ok(open.includes(key));
      const lease = new AbortController();
      assert.equal(
        await store.completeUpload(key, parts, lease.signal),
        'completed',
      );
      lease.abort();
      assert.equal(await store.listParts(key), null);
      assert.equal(await store.declaredSize(key), first.length + last.length);
      assert.ok((await keysOf(store.listUploads('staging/'))).includes(key));
      assert.equal(
        await store.writePart(key, 1, Readable.from([Buffer.from('late')]), 4),
        false,
      );
      assert.equal(await store.completeUpload(key, parts), 'completed');
      const joined = await bytesOf(await store.read(key));
      assert.equal(joined.length, first.length + last.length);
      assert.ok(joined.subarray(0, first.length).equals(first));
      assert.equal(joined.subarray(first.length).toString(), 'the last part');
      await store.abortUpload(key);
      assert.equal(await store.declaredSize(key), null);
      assert.equal(await store.completeUpload(key, parts), 'completed');
      await store.remove(key);
      assert.equal(await store.completeUpload(key, parts), 'missing');
    },
  );

  await t.test(
    'a completion joins the parts that it checked, and no part sent after',
    async () => {
      // Review of record 0192. The store listed the parts again when it
      // joined them, so a part sent between the check and the join made an
      // archive that nobody checked.
      const key = importKey(workspaceId, randomUUID(), randomUUID());
      const first = Buffer.alloc(minimumPartBytes, 0x62);
      await store.startUpload(key, 1);
      await store.writePart(key, 1, Readable.from([first]), first.length);
      await store.writePart(key, 2, Readable.from([Buffer.from('end')]), 3);
      const checked = (await store.listParts(key)) ?? [];
      assert.equal(checked.length, 2);
      await store.writePart(key, 2, Readable.from([Buffer.from('later')]), 5);
      assert.equal(await store.completeUpload(key, checked), 'changed');
      // The upload and its parts stay, so a new check can join them.
      const again = (await store.listParts(key)) ?? [];
      assert.deepEqual(
        again.map((part) => part.size),
        [first.length, 5],
      );
      assert.equal(await store.completeUpload(key, again), 'completed');
      assert.equal(await store.size(key), first.length + 5);
      await store.remove(key);
    },
  );

  await t.test(
    'a part that arrives after an abort leaves nothing behind',
    async () => {
      // Review of record 0192. The file store made the folder of the part
      // again when it moved the part into place, so a part that arrived
      // while the cleanup aborted its upload left a folder with no marker
      // that nothing removed.
      const key = importKey(workspaceId, randomUUID(), randomUUID());
      await store.startUpload(key, 1);
      const body = new PassThrough();
      body.write(Buffer.from('par'));
      const written = store.writePart(key, 1, body, 4);
      await store.abortUpload(key);
      body.end(Buffer.from('t'));
      assert.equal(await written, false);
      assert.equal(await store.listParts(key), null);
      assert.ok(!(await keysOf(store.listUploads('staging/'))).includes(key));
    },
  );

  await t.test('an aborted upload leaves no part', async () => {
    const key = importKey(workspaceId, randomUUID(), randomUUID());
    await store.startUpload(key, 1);
    await store.writePart(key, 1, Readable.from([Buffer.from('part')]), 4);
    await store.abortUpload(key);
    assert.equal(await store.listParts(key), null);
    assert.equal(await store.completeUpload(key, []), 'missing');
    assert.equal(await store.size(key), null);
    // An abort of an upload that is not open needs nothing.
    await store.abortUpload(key);
  });

  await t.test(
    'a queued session delete can find the upload without a session ID',
    async () => {
      const key = importKey(workspaceId, randomUUID(), randomUUID());
      await store.startUpload(key, 1);
      assert.equal(
        await store.writePart(key, 1, Readable.from([Buffer.from('p')]), 1),
        true,
      );
      await store.abortUploadSession(key, null);
      assert.equal(await store.declaredSize(key), null);
      assert.equal(await store.listParts(key), null);
    },
  );

  await t.test(
    'the cleanup takes what nobody finished after a day, and nothing else',
    async () => {
      const staged = stagingKey(randomUUID());
      const finished = attachmentKey(workspaceId, digest('kept'));
      const upload = importKey(workspaceId, randomUUID(), randomUUID());
      await store.write(staged, Readable.from([Buffer.from('s')]), 1);
      await store.write(finished, Readable.from([Buffer.from('f')]), 1);
      await store.startUpload(upload, 1);
      await store.writePart(upload, 1, Readable.from([Buffer.from('p')]), 1);
      // Inside the day nothing goes.
      const early = await removeStaleObjects(store, new Date());
      assert.equal(await store.size(staged), 1);
      assert.notEqual(await store.listParts(upload), null);
      assert.ok(early.objects >= 0 && early.uploads >= 0);
      // A day later the staged object and the open upload go, and the
      // finished object stays.
      const later = new Date(Date.now() + stagingLifetimeMs + 60 * 60 * 1000);
      const removed = await removeStaleObjects(store, later);
      assert.ok(removed.objects >= 1);
      assert.ok(removed.uploads >= 1);
      assert.equal(await store.size(staged), null);
      assert.equal(await store.listParts(upload), null);
      assert.equal(await store.size(finished), 1);
      assert.deepEqual(await keysOf(store.list('staging/')), []);
      await store.removePrefix(workspacePrefix(workspaceId));
    },
  );

  await t.test('the probe answers', async () => {
    assert.equal(await store.probe(), true);
  });
}

await test('the file store keeps the contract of the port', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tidynotebook-objects-'));
  const store = openFileObjectStore(root);
  try {
    await portContract(t, store);
    // A finished object is at the relative path of its key, which is the
    // path that the file store has always used.
    const key = attachmentKey(randomUUID(), digest('path'));
    await store.write(key, Readable.from([Buffer.from('p')]), 1);
    assert.equal((await readFile(join(root, key))).toString(), 'p');
    assert.equal(
      await openFileObjectStore(join(root, 'missing')).probe(),
      false,
    );
    // The file store states the free space of its volume.
    assert.ok(((await store.room()) ?? 0) > 0);
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test('a part sent again after the check cannot change the join', async () => {
  // Codex review of PR 288. The file store checked the time and the size of
  // each part by its name, then opened the part by its name again, so a part
  // sent again in between put bytes in the join that nobody checked.
  const root = await mkdtemp(join(tmpdir(), 'tidynotebook-objects-swap-'));
  const store = openFileObjectStore(root, {
    onPartsChecked: async (folder) => {
      const swap = join(root, 'tmp', 'swap');
      await mkdir(join(root, 'tmp'), { recursive: true });
      await writeFile(swap, 'NEW');
      await rename(swap, join(folder, 'part-00002'));
    },
  });
  try {
    const key = importKey(randomUUID(), randomUUID(), randomUUID());
    await store.startUpload(key, 6);
    await store.writePart(key, 1, Readable.from([Buffer.from('one')]), 3);
    await store.writePart(key, 2, Readable.from([Buffer.from('two')]), 3);
    const parts = (await store.listParts(key)) ?? [];
    assert.equal(await store.completeUpload(key, parts), 'completed');
    assert.equal((await bytesOf(await store.read(key))).toString(), 'onetwo');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

await test(
  'a replacement part that finishes after the join is refused',
  { timeout: 5_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'tidynotebook-objects-replace-'));
    const store = openFileObjectStore(root);
    const key = importKey(randomUUID(), randomUUID(), randomUUID());
    const late = new PassThrough();
    try {
      await store.startUpload(key, 3);
      await store.writePart(key, 1, Readable.from([Buffer.from('old')]), 3);
      const parts = await store.listParts(key);
      assert.ok(parts);
      const writing = store.writePart(key, 1, late, 3);
      try {
        const signal = AbortSignal.timeout(2_000);
        while ((await readdir(join(root, 'tmp'))).length === 0)
          await delay(5, undefined, { signal });
        assert.equal(await store.completeUpload(key, parts), 'completed');
      } finally {
        late.end('new');
      }
      assert.equal(await writing, false);
      assert.equal(await store.listParts(key), null);
      assert.equal(await store.declaredSize(key), 3);
      assert.equal((await bytesOf(await store.read(key))).toString(), 'old');
      assert.deepEqual(await readdir(join(root, 'tmp')), []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

await test(
  'a staged file-store join cannot overwrite a newer winning archive',
  { timeout: 5_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'tidynotebook-objects-join-'));
    const paused = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let attempts = 0;
    const store = openFileObjectStore(root, {
      async onArchiveStaged() {
        if (++attempts === 1) {
          paused.resolve();
          await resume.promise;
        }
      },
    });
    try {
      const key = importKey(randomUUID(), randomUUID(), randomUUID());
      await store.startUpload(key, 3);
      await store.writePart(key, 1, Readable.from([Buffer.from('old')]), 3);
      const first = await store.listParts(key);
      assert.ok(first);
      const stale = store.completeUpload(key, first);
      try {
        await paused.promise;
        await store.writePart(key, 1, Readable.from([Buffer.from('new')]), 3);
        const second = await store.listParts(key);
        assert.ok(second);
        assert.equal(await store.completeUpload(key, second), 'completed');
        assert.equal((await bytesOf(await store.read(key))).toString(), 'new');
        assert.equal(await readFile(join(root, key), 'utf8'), 'new');
      } finally {
        resume.resolve();
        assert.equal(await stale, 'corrupt');
      }
      assert.equal((await bytesOf(await store.read(key))).toString(), 'new');
      assert.equal(await store.listParts(key), null);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

await test('prefix removal hides a completed filesystem archive while retaining metadata', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tidynotebook-objects-prefix-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = openFileObjectStore(root);
  const accountId = randomUUID();
  const key = importKey(randomUUID(), accountId, randomUUID());
  await store.startUpload(key, 3);
  await store.writePart(key, 1, Readable.from([Buffer.from('zip')]), 3);
  const parts = await store.listParts(key);
  assert.ok(parts);
  assert.equal(await store.completeUpload(key, parts), 'completed');
  const open = await store.openLocalArchive?.(key);
  assert.ok(open);
  await open.close();
  await store.removePrefix(accountImportPrefix(accountId));
  assert.equal(await store.read(key), null);
  assert.equal(await store.size(key), null);
  assert.equal(await store.declaredSize(key), 3);
});

await test(
  'a delayed legacy join cannot overwrite the new filesystem intake',
  { timeout: 5_000 },
  async (t) => {
    const root = await mkdtemp(
      join(tmpdir(), 'tidynotebook-objects-legacy-race-'),
    );
    const paused = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    t.after(async () => {
      resume.resolve();
      await rm(root, { recursive: true, force: true });
    });
    let joins = 0;
    const store = openFileObjectStore(root, {
      async onPartsChecked() {
        if (++joins !== 1) return;
        paused.resolve();
        await resume.promise;
      },
    });
    const key = importKey(randomUUID(), randomUUID(), randomUUID());
    await store.startUpload(key, 3);
    await store.writePart(key, 1, Readable.from([Buffer.from('old')]), 3);
    const previous = await store.listParts(key);
    assert.ok(previous);
    const stale = store.completeUpload(key, previous, undefined, {
      legacy: true,
    });
    try {
      await paused.promise;
      await store.writePart(key, 1, Readable.from([Buffer.from('new')]), 3);
      const replacement = await store.listParts(key);
      assert.ok(replacement);
      assert.equal(await store.completeUpload(key, replacement), 'completed');
      resume.resolve();
      assert.equal(await stale, 'corrupt');
      assert.equal((await bytesOf(await store.read(key))).toString(), 'new');
    } finally {
      resume.resolve();
      await stale.catch(() => undefined);
    }
  },
);

await test(
  'a concurrent filesystem completion verifies the winner after the parts move',
  { timeout: 5_000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'tidynotebook-objects-recheck-'));
    const store = openFileObjectStore(root);
    const key = importKey(randomUUID(), randomUUID(), randomUUID());
    const paused = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    t.after(async () => {
      resume.resolve();
      t.mock.restoreAll();
      syncBuiltinESMExports();
      await rm(root, { recursive: true, force: true });
    });
    await store.startUpload(key, 3);
    await store.writePart(key, 1, Readable.from([Buffer.from('zip')]), 3);
    const parts = await store.listParts(key);
    assert.ok(parts);
    const open = fs.open;
    let blocked = false;
    t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
      if (
        !blocked &&
        typeof args[0] === 'string' &&
        args[0].endsWith('/part-00001')
      ) {
        blocked = true;
        paused.resolve();
        await resume.promise;
      }
      return open(...args);
    });
    syncBuiltinESMExports();
    const waiting = store.completeUpload(key, parts);
    try {
      await paused.promise;
      assert.equal(await store.completeUpload(key, parts), 'completed');
      resume.resolve();
      assert.equal(await waiting, 'completed');
    } finally {
      resume.resolve();
      await waiting.catch(() => undefined);
    }
  },
);

await test('a cancelled filesystem join removes its staged candidate and keeps the parts', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tidynotebook-objects-candidate-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const controller = new AbortController();
  const cancelled = new Error('The archive lease was lost.');
  const store = openFileObjectStore(root, {
    onArchiveStaged: () => {
      controller.abort(cancelled);
      return Promise.resolve();
    },
  });
  const key = importKey(randomUUID(), randomUUID(), randomUUID());
  await store.startUpload(key, 3);
  await store.writePart(key, 1, Readable.from([Buffer.from('zip')]), 3);
  const parts = await store.listParts(key);
  assert.ok(parts);
  await assert.rejects(
    store.completeUpload(key, parts, controller.signal),
    cancelled,
  );
  assert.deepEqual(await store.listParts(key), parts);
  const entries = await readdir(join(root, 'uploads'), { recursive: true });
  assert.ok(entries.every((entry) => !entry.includes('archive-')));
});

await test('an aborted local join keeps the parts for the next attempt', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tidynotebook-objects-abort-'));
  const controller = new AbortController();
  const stopped = new Error('The import lost its reservation.');
  const store = openFileObjectStore(root, {
    onPartsChecked: () => {
      controller.abort(stopped);
      return Promise.resolve();
    },
  });
  try {
    const key = importKey(randomUUID(), randomUUID(), randomUUID());
    await store.startUpload(key, 3);
    await store.writePart(key, 1, Readable.from([Buffer.from('one')]), 3);
    const parts = await store.listParts(key);
    assert.ok(parts);
    await assert.rejects(
      store.completeUpload(key, parts, controller.signal),
      stopped,
    );
    assert.deepEqual(await store.listParts(key), parts);
    assert.equal(await store.size(key), null);
    assert.deepEqual(await readdir(join(root, 'tmp')), []);
    assert.equal(await store.completeUpload(key, parts), 'completed');
    assert.equal((await bytesOf(await store.read(key))).toString(), 'one');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

await test(
  'a filesystem activity check stops its worker when aborted',
  { timeout: 5_000 },
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'tidynotebook-activity-'));
    try {
      const store = openFileObjectStore(root);
      const key = importKey(randomUUID(), randomUUID(), randomUUID());
      await store.startUpload(key, 1);
      assert.ok(
        await store.lastUploadActivity(key, new AbortController().signal),
      );
      const controller = new AbortController();
      const reason = new Error('The activity check was cancelled.');
      const pending = store.lastUploadActivity(key, controller.signal);
      controller.abort(reason);
      await assert.rejects(pending, (error) => error === reason);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

await test(
  'a filesystem activity check releases its caller while the worker stops',
  { timeout: 5_000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'tidynotebook-activity-'));
    const stop = Promise.withResolvers<void>();
    const terminate: unknown = Reflect.get(Worker.prototype, 'terminate');
    assert.ok(typeof terminate === 'function');
    const stopWorker = (worker: Worker): Promise<number> => {
      const result: unknown = Reflect.apply(terminate, worker, []);
      assert.ok(result instanceof Promise);
      return result;
    };
    let waiting = false;
    let stopping: Promise<number> | undefined;
    t.mock.method(Worker.prototype, 'terminate', function (this: Worker) {
      if (waiting) return stopWorker(this);
      waiting = true;
      return (stopping = stop.promise.then(() => stopWorker(this)));
    });
    try {
      const store = openFileObjectStore(root);
      const first = importKey(randomUUID(), randomUUID(), randomUUID());
      const next = importKey(randomUUID(), randomUUID(), randomUUID());
      await store.startUpload(first, 1);
      await store.startUpload(next, 1);
      const controller = new AbortController();
      const reason = new Error('The activity check was cancelled.');
      const pending = store.lastUploadActivity(first, controller.signal);
      controller.abort(reason);
      await assert.rejects(pending, (error) => error === reason);
      assert.equal(waiting, true);
      assert.ok(
        await store.lastUploadActivity(next, new AbortController().signal),
      );
    } finally {
      stop.resolve();
      await stopping;
      await rm(root, { recursive: true, force: true });
    }
  },
);

await test('the S3 store keeps the contract of the port', async (t) => {
  const bucket = await createTestBucket();
  try {
    await portContract(t, bucket.store);
    await t.test(
      'a stale S3 join cannot publish or accept another part list',
      async (t) => {
        const store = bucket.store;
        const key = importKey(randomUUID(), randomUUID(), randomUUID());
        const paused = Promise.withResolvers<void>();
        const resume = Promise.withResolvers<void>();
        const send: unknown = Reflect.get(S3Client.prototype, 'send');
        assert.ok(typeof send === 'function');
        let calls = 0;
        t.mock.method(
          S3Client.prototype,
          'send',
          async function (this: S3Client, ...args: unknown[]) {
            if (
              args[0] instanceof CompleteMultipartUploadCommand &&
              ++calls === 1
            ) {
              paused.resolve();
              await resume.promise;
            }
            return Reflect.apply(send, this, args);
          },
        );
        await store.startUpload(key, 3);
        await store.writePart(key, 1, Readable.from([Buffer.from('old')]), 3);
        const first = await store.listParts(key);
        assert.ok(first);
        const stale = store.completeUpload(key, first);
        try {
          await paused.promise;
          await store.writePart(key, 1, Readable.from([Buffer.from('new')]), 3);
          const second = await store.listParts(key);
          assert.ok(second);
          assert.equal(await store.completeUpload(key, second), 'completed');
          assert.equal(await store.completeUpload(key, second), 'completed');
          assert.equal(
            (await bytesOf(await store.read(key))).toString(),
            'new',
          );
        } finally {
          resume.resolve();
          assert.equal(await stale, 'corrupt');
          await store.abortUpload(key);
          await store.remove(key);
        }
      },
    );
    await t.test(
      'an upload that the service ended answers as no upload',
      async () => {
        // A rule of R2 or of MinIO ends an upload that waits too long, and
        // leaves the marker of the upload in place.
        const key = importKey(randomUUID(), randomUUID(), randomUUID());
        await bucket.store.startUpload(key, 1);
        await bucket.store.writePart(
          key,
          1,
          Readable.from([Buffer.from('p')]),
          1,
        );
        const parts = (await bucket.store.listParts(key)) ?? [];
        await bucket.abortBehindTheStore(key);
        assert.equal(await bucket.store.listParts(key), null);
        assert.equal(
          await bucket.store.writePart(
            key,
            2,
            Readable.from([Buffer.from('q')]),
            1,
          ),
          false,
        );
        assert.equal(await bucket.store.completeUpload(key, parts), 'missing');
        await bucket.store.abortUpload(key);
        assert.deepEqual(
          await keysOf(bucket.store.listUploads('staging/')),
          [],
        );
      },
    );
    await t.test(
      'an upload whose marker cannot be written goes at once',
      async () => {
        // Review of record 0192. An upload whose marker write failed had no
        // marker, so nothing found it again and nothing aborted it. MinIO
        // refuses a name segment past 255 bytes, which the marker passes and
        // the upload does not.
        const key = `staging/imports/${'a'.repeat(250)}`;
        await assert.rejects(bucket.store.startUpload(key, 1));
        assert.deepEqual(await bucket.uploadsOf(key), []);
      },
    );
    await t.test('the probe writes once and leaves no object', async () => {
      // Codex review of PR 288. The probe of an S3 store writes, reads and
      // removes one object under its own prefix, which no cleanup lists.
      assert.equal(await bucket.store.probe(), true);
      assert.equal(await bucket.store.probe(), true);
      assert.deepEqual(await keysOf(bucket.store.list(probePrefix)), []);
    });
    await t.test(
      'cleanup without a session ID aborts the native S3 upload',
      async () => {
        const key = importKey(randomUUID(), randomUUID(), randomUUID());
        await bucket.store.startUpload(key, 1);
        assert.equal(
          await bucket.store.writePart(key, 1, Readable.from(['x']), 1),
          true,
        );
        assert.equal((await bucket.uploadsOf(key)).length, 1);
        await bucket.store.abortUploadSession(key, null);
        assert.deepEqual(await bucket.uploadsOf(key), []);
      },
    );
    await t.test('the S3 store states no bound of its room', async () => {
      assert.equal(await bucket.store.room(), null);
    });
    await t.test(
      'the multipart scan caps an unpaged MinIO listing and resumes after the last session goes',
      async () => {
        const pageOf = bucket.store.listArchiveMultipartPage?.bind(
          bucket.store,
        );
        assert.ok(pageOf);
        const account = randomUUID();
        const workspace = randomUUID();
        const keys = Array.from({ length: 37 }, () =>
          importKey(workspace, account, randomUUID()),
        );
        for (const key of keys) await bucket.store.startUpload(key, 1);
        const signal = AbortSignal.timeout(5_000);
        const first = await pageOf(null, signal);
        assert.equal(first.sessions.length, 32);
        assert.equal(first.next?.clientOrder, true);
        assert.ok(first.next);
        await bucket.store.abortUpload(first.next.keyMarker);
        const second = await pageOf(first.next, signal);
        assert.equal(second.next, null);
        assert.deepEqual(
          [...first.sessions, ...second.sessions].map(({ key }) => key).sort(),
          keys.sort(),
        );
        for (const key of keys) await bucket.store.abortUpload(key);
      },
    );
    await t.test('a service that never answers ends the call', async () => {
      // Review of record 0192. The client had no timeout, so a call that
      // hung held a finalize, and the lock of its workspace, for ever.
      const silent = createServer(() => undefined);
      const sockets: Socket[] = [];
      silent.on('connection', (socket) => sockets.push(socket));
      await new Promise<void>((resolve) =>
        silent.listen(0, '127.0.0.1', resolve),
      );
      const address = silent.address();
      assert.ok(address !== null && typeof address === 'object');
      const hung = openS3ObjectStore(
        {
          ...bucket.settings,
          endpoint: `http://127.0.0.1:${String(address.port)}`,
        },
        { connectionMs: 500, idleMs: 500 },
      );
      try {
        const started = Date.now();
        await assert.rejects(hung.size(stagingKey(randomUUID())));
        assert.equal(await hung.probe(), false);
        assert.ok(Date.now() - started < 10_000, 'the calls ended');
      } finally {
        hung.close();
        for (const socket of sockets) socket.destroy();
        await new Promise((resolve) => silent.close(resolve));
      }
    });
    // A bucket that is not there does not answer the probe.
    const absent = openS3ObjectStore({
      ...bucket.settings,
      bucket: `${bucket.settings.bucket}-absent`,
    });
    try {
      assert.equal(await absent.probe(), false);
    } finally {
      absent.close();
    }
  } finally {
    await bucket.destroy();
  }
});
