/**
 * Every limit and every job holds across server processes (record 0121).
 *
 * Two server instances over one database stand for two processes of one
 * installation. A limit that one of them counts must hold for the other, and
 * a maintenance job that both start must run once.
 */
import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import fs, { mkdtemp, rm } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { getSetupStatus, signInWithPassword } from '@tidynotebook/api-client';
import { createApp, loadServerConfig } from '@tidynotebook/server';
import {
  importKey,
  openCoordination,
  openFileObjectStore,
  removeStaleObjects,
  stagingLifetimeMs,
} from '@tidynotebook/storage-server';
import { createDisposableDatabase, openSession } from './support/database.ts';
import { mockTimers } from './support/timers.ts';

function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(
  join(tmpdir(), 'tidynotebook-shared-limits-'),
);
const config = loadServerConfig({
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
  TIDYNOTEBOOK_AUTH_SECRET: 'shared-limits-test-secret-0123456789ab',
  TIDYNOTEBOOK_LOG_LEVEL: 'silent',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S: '60',
  TIDYNOTEBOOK_RATE_LIMIT_MAX: '2',
});

/** One listening instance and the base address that reaches it. */
async function instance(): Promise<{
  readonly app: Awaited<ReturnType<typeof createApp>>;
  readonly baseUrl: string;
}> {
  const app = await createApp(config);
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address: string | AddressInfo | null = app.server.address();
  if (address === null || typeof address === 'string')
    throw new Error('The test server did not bind a TCP port.');
  return {
    app,
    baseUrl: `http://127.0.0.1:${String(address.port)}`,
  };
}

const one = await instance();
const two = await instance();

await test('two instances share the count of a limited route', async () => {
  // The limit is two. One attempt on each instance uses it up, so the third
  // is refused wherever it arrives.
  const first = await getSetupStatus({ baseUrl: one.baseUrl });
  const second = await getSetupStatus({ baseUrl: two.baseUrl });
  const third = await getSetupStatus({ baseUrl: one.baseUrl });
  const fourth = await getSetupStatus({ baseUrl: two.baseUrl });
  assert.equal(responseOf(first.response).status, 200);
  assert.equal(responseOf(second.response).status, 200);
  assert.equal(responseOf(third.response).status, 429);
  assert.equal(responseOf(fourth.response).status, 429);
});

await test('two instances share the count of the sign-in route', async () => {
  const body = { email: 'missing@notes.invalid', password: 'missing-password' };
  const headers = { origin: config.origin };
  const statuses = [];
  for (const target of [one, two, one, two]) {
    const answer = await signInWithPassword({
      baseUrl: target.baseUrl,
      headers,
      body,
    });
    statuses.push(responseOf(answer.response).status);
  }
  // Two refused passwords, then the limit, on both instances.
  assert.deepEqual(statuses.slice(2), [429, 429]);
  assert.ok(statuses.slice(0, 2).every((status) => status !== 429));
  // Both instances run in this one process, where the memory of the library
  // is shared too, so the statuses alone cannot tell the two storages apart.
  // The row can: the count lives in the table that every process reads.
  const session = await openSession(database.migrationUrl);
  try {
    const rows = await session.query<{ count: number }>(
      `select count from auth_rate_limit where key like '%/sign-in/email'`,
    );
    assert.equal(rows.length, 1);
    assert.ok((rows[0]?.count ?? 0) >= 2);
  } finally {
    await session.close();
  }
});

await test('admissions from two processes at the same time admit the maximum', async () => {
  const left = openCoordination(database.runtimeUrl, { poolSize: 4 });
  const right = openCoordination(database.runtimeUrl, { poolSize: 4 });
  try {
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        (index % 2 === 0 ? left : right).admitAttempts(
          [
            { key: `admit-address-${String(index)}`, max: 3 },
            { key: 'admit-account', max: 5 },
          ],
          60_000,
        ),
      ),
    );
    const admitted = answers.filter((entry) => entry.admitted);
    assert.equal(admitted.length, 5);
    assert.ok(answers.every((entry) => entry.admitted || entry.ttl > 0));
    assert.equal((await left.readAttempt('admit-account', 60_000)).current, 5);
    // Only the admitted addresses count. A refused one holds no attempt.
    let counted = 0;
    for (let index = 0; index < 20; index += 1)
      counted += (
        await right.readAttempt(`admit-address-${String(index)}`, 60_000)
      ).current;
    assert.equal(counted, 5);
    // A refused admission leaves no row, not even one with a zero count.
    const session = await openSession(database.migrationUrl);
    try {
      const rows = await session.query<{ key: string; count: number }>(
        `select key, count from attempt_counters where key like 'admit-address-%'`,
      );
      assert.equal(rows.length, 5);
      assert.ok(rows.every((row) => row.count === 1));
    } finally {
      await session.close();
    }
    // A key that a caller names twice counts once and does not fail.
    assert.equal(
      (
        await left.admitAttempts(
          [
            { key: 'admit-twice', max: 3 },
            { key: 'admit-twice', max: 3 },
          ],
          60_000,
        )
      ).admitted,
      true,
    );
    assert.equal((await right.readAttempt('admit-twice', 60_000)).current, 1);
    // A full key refuses without a write, so its row keeps its count.
    const before = await left.readAttempt('admit-account', 60_000);
    assert.equal(
      (await right.admitAttempts([{ key: 'admit-account', max: 5 }], 60_000))
        .admitted,
      false,
    );
    assert.equal(
      (await left.readAttempt('admit-account', 60_000)).current,
      before.current,
    );
  } finally {
    await left.close();
    await right.close();
  }
});

await test('counts from two processes at the same time all count', async () => {
  const left = openCoordination(database.runtimeUrl, { poolSize: 4 });
  const right = openCoordination(database.runtimeUrl, { poolSize: 4 });
  try {
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        (index % 2 === 0 ? left : right).countAttempt('race-key', 60_000),
      ),
    );
    const counts = answers.map((entry) => entry.current).sort((a, b) => a - b);
    assert.deepEqual(
      counts,
      Array.from({ length: 20 }, (_, index) => index + 1),
    );
    assert.equal((await left.readAttempt('race-key', 60_000)).current, 20);
    assert.ok(
      (await right.readAttempt('race-key', 60_000)).ttl > 0,
      'the window has time left',
    );
    // A pruned counter starts again.
    assert.ok((await left.pruneAttempts(new Date(Date.now() + 1000))) >= 1);
    assert.equal((await right.readAttempt('race-key', 60_000)).current, 0);
  } finally {
    await left.close();
    await right.close();
  }
});

await test('two instances run one job once', async () => {
  const left = openCoordination(database.runtimeUrl, { poolSize: 2 });
  const right = openCoordination(database.runtimeUrl, { poolSize: 2 });
  try {
    let runs = 0;
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started = (): void => {};
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    const first = left.runExclusive('cleanup', async () => {
      runs += 1;
      started();
      await held;
    });
    await running;
    // The second process finds the job running and skips this run.
    assert.equal(
      await right.runExclusive('cleanup', async () => {
        runs += 1;
      }),
      false,
    );
    release();
    assert.equal(await first, true);
    assert.equal(runs, 1);
    // Once the run ends, the next run of either process goes ahead, and a job
    // of another name never waited on this one.
    assert.equal(
      await right.runExclusive('cleanup', async () => {
        runs += 1;
      }),
      true,
    );
    assert.equal(runs, 2);
  } finally {
    await left.close();
    await right.close();
  }
});

await test('serialized work of one key waits for the work before it in another process', async () => {
  // Codex review of PR 288. Two starts of an import of one account ran at
  // once on two processes, so the work that the second one did first
  // waited for nothing.
  const left = openCoordination(database.runtimeUrl, { poolSize: 2 });
  const right = openCoordination(database.runtimeUrl, { poolSize: 2 });
  try {
    const order: string[] = [];
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started = (): void => {};
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    const first = left.runSerialized('import-start:one', async () => {
      order.push('first starts');
      started();
      await held;
      order.push('first ends');
      return 'first';
    });
    await running;
    const second = right.runSerialized('import-start:one', async () => {
      order.push('second runs');
      return 'second';
    });
    // Work of another key does not wait.
    assert.equal(
      await right.runSerialized('import-start:two', async () => 'other'),
      'other',
    );
    release();
    assert.deepEqual(await Promise.all([first, second]), ['first', 'second']);
    assert.deepEqual(order, ['first starts', 'first ends', 'second runs']);
  } finally {
    await left.close();
    await right.close();
  }
});

await test('serialized work preserves its result and earlier errors after a failed unlock', async (t) => {
  const coordination = openCoordination(database.runtimeUrl, { poolSize: 1 });
  t.after(() => coordination.close());
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  const stopped = t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      if (typeof args[0] === 'string' && args[0].includes('pg_advisory_unlock'))
        throw Object.assign(new Error('Test connection stopped.'), {
          code: '57P01',
        });
      return Reflect.apply(query, this, args);
    },
  );
  const first = new Error('The import failed.');
  const name = 'import-start:unlock-failure';
  await assert.rejects(
    coordination.runSerialized(name, () => Promise.reject(first)),
    (error) => error === first,
  );
  assert.equal(
    await coordination.runSerialized(name, () => Promise.resolve(true)),
    true,
  );
  stopped.mock.restore();
  assert.equal(
    await coordination.runSerialized(name, () => Promise.resolve(true)),
    true,
  );
});

await test('an import lock connection closes promptly when it becomes idle', async (t) => {
  const coordination = openCoordination(database.runtimeUrl);
  t.after(() => coordination.close());
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  const closed = Promise.withResolvers<boolean>();
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      if (args[0] === 'select pg_advisory_lock(hashtext($1)::bigint)')
        this.once('end', () => closed.resolve(true));
      return Reflect.apply(query, this, args);
    },
  );
  await coordination.runSerialized('import-start:idle-expiry', () =>
    Promise.resolve(),
  );
  assert.equal(
    await Promise.race([closed.promise, delay(3000, false, { ref: false })]),
    true,
    'the import lock connection stayed open after the start ended',
  );
});

await test(
  'four stalled deletes release database connections and renew their claims',
  { timeout: 8_000 },
  async (t) => {
    const jobs = openCoordination(database.runtimeUrl);
    const replica = openCoordination(database.runtimeUrl);
    const deadline = new AbortController();
    const storage = Promise.withResolvers<void>();
    const started = Array.from({ length: 4 }, () =>
      Promise.withResolvers<string>(),
    );
    const renewed = Promise.withResolvers<void>();
    const query: unknown = Reflect.get(pg.Client.prototype, 'query');
    assert.ok(typeof query === 'function');
    const key = (index: number) => `stalled-archive-delete-${index}`;
    t.mock.method(
      pg.Client.prototype,
      'query',
      function (this: pg.Client, ...args: unknown[]) {
        if (
          args[0] !==
            'select public.notesapp_renew_archive_delete_claim($1, $2, $3) as held' ||
          !Array.isArray(args[1]) ||
          args[1][0] !== key(0)
        )
          return Reflect.apply(query, this, args);
        const callback = args.at(-1);
        assert.ok(typeof callback === 'function');
        return Reflect.apply(query, this, [
          ...args.slice(0, -1),
          (error: unknown, result: unknown) => {
            if (!error) renewed.resolve();
            return Reflect.apply(callback, undefined, [error, result]);
          },
        ]);
      },
    );
    mockTimers(t, ['setInterval', 'setTimeout']);
    const deletes = started.map((entered, index) =>
      jobs.withArchiveDeleteClaim(
        key(index),
        deadline.signal,
        async (claim) => {
          entered.resolve(claim.owner);
          await storage.promise;
          return true;
        },
      ),
    );
    const settled = Promise.allSettled(deletes);
    const admin = await openSession(database.migrationUrl);
    try {
      const [owner] = await Promise.all(
        started.map((entered) => entered.promise),
      );
      const expiry = () =>
        admin.query<{ expiry: Date }>(
          'select expires_at as expiry from archive_delete_claims where object_key = $1 and owner = $2',
          [key(0), owner],
        );
      const [before] = await expiry();
      deadline.abort();
      assert.equal(
        await jobs.runSerialized('import-start:unrelated', () =>
          Promise.resolve(true),
        ),
        true,
      );
      assert.equal(
        await replica.withArchiveDeleteClaim(
          key(0),
          new AbortController().signal,
          () => Promise.resolve(true),
        ),
        false,
      );
      t.mock.timers.tick(10_000);
      await renewed.promise;
      const [after] = await expiry();
      assert.ok(before && after && after.expiry > before.expiry);
    } finally {
      storage.resolve();
      await settled;
      t.mock.timers.reset();
      await jobs.close();
      await replica.close();
      await admin.close();
    }
  },
);

await test('a new owner can take over an expired archive delete claim', async (t) => {
  const admin = await openSession(database.migrationUrl);
  const jobs = openCoordination(database.runtimeUrl);
  t.after(async () => {
    await jobs.close();
    await admin.close();
  });
  const key = 'abandoned-archive-delete';
  const oldOwner = randomUUID();
  await admin.query(
    "insert into archive_delete_claims (object_key, owner, expires_at) values ($1, $2, clock_timestamp() - interval '1 second')",
    [key, oldOwner],
  );
  assert.equal(
    await jobs.withArchiveDeleteClaim(
      key,
      new AbortController().signal,
      async (claim) => {
        assert.notEqual(claim.owner, oldOwner);
        await admin.query(
          'select public.notesapp_release_archive_delete_claim($1, $2)',
          [key, oldOwner],
        );
        assert.deepEqual(
          await admin.query(
            'select owner from archive_delete_claims where object_key = $1',
            [key],
          ),
          [{ owner: claim.owner }],
        );
        return true;
      },
    ),
    true,
  );
  assert.deepEqual(
    await admin.query(
      'select owner from archive_delete_claims where object_key = $1',
      [key],
    ),
    [],
  );
});

await test(
  'an expired file delete removes only the path it detached before expiry',
  { timeout: 8_000 },
  async (t) => {
    const first = openCoordination(database.runtimeUrl);
    const second = openCoordination(database.runtimeUrl);
    const admin = await openSession(database.migrationUrl);
    const firstStore = openFileObjectStore(storageRoot);
    const secondStore = openFileObjectStore(storageRoot);
    const key = importKey(randomUUID(), randomUUID(), randomUUID());
    const live = join(storageRoot, key);
    const trash = join(storageRoot, 'archive-trash');
    const entered = Promise.withResolvers<string>();
    const settled = Promise.withResolvers<void>();
    const deadline = new AbortController();
    await firstStore.write(key, Readable.from(['original']), 8);
    const physicalRemovals: string[] = [];
    const remove = fs.rm;
    t.mock.method(
      fs,
      'rm',
      async (
        path: Parameters<typeof remove>[0],
        options?: Parameters<typeof remove>[1],
      ) => {
        if (
          typeof path === 'string' &&
          (path === live || path.startsWith(trash))
        ) {
          physicalRemovals.push(path);
          if (physicalRemovals.length === 1) {
            entered.resolve(path);
            await settled.promise;
          }
        }
        await remove(path, options);
      },
    );
    syncBuiltinESMExports();
    const deletion = first.withArchiveDeleteClaim(
      key,
      deadline.signal,
      async (claim) => {
        await firstStore.remove(key, claim.signal);
        return true;
      },
    );
    try {
      const detached = await Promise.race([entered.promise, deletion]);
      assert.equal(typeof detached, 'string');
      deadline.abort();
      await admin.query(
        "update archive_delete_claims set expires_at = clock_timestamp() - interval '1 millisecond' where object_key = $1",
        [key],
      );
      assert.equal(
        await second.withArchiveDeleteClaim(
          key,
          AbortSignal.timeout(2_000),
          async (claim) => {
            await secondStore.remove(key, claim.signal);
            return true;
          },
        ),
        true,
      );
      assert.deepEqual(physicalRemovals, [detached]);
      assert.equal(await secondStore.size(key), null);
      await secondStore.write(key, Readable.from(['replacement']), 11);
      settled.resolve();
      assert.equal(await deletion, true);
      assert.equal(await fs.readFile(live, 'utf8'), 'replacement');
      assert.deepEqual(await fs.readdir(trash), []);
    } finally {
      settled.resolve();
      await Promise.allSettled([deletion]);
      t.mock.restoreAll();
      syncBuiltinESMExports();
      await Promise.all([first.close(), second.close(), admin.close()]);
      firstStore.close();
      secondStore.close();
    }
  },
);

await test('scheduled object cleanup reclaims a file detached by an interrupted delete', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tidynotebook-detached-archive-'));
  const store = openFileObjectStore(root);
  const key = importKey(randomUUID(), randomUUID(), randomUUID());
  const trash = join(root, 'archive-trash');
  const remove = fs.rm;
  t.after(async () => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    store.close();
    await remove(root, { recursive: true, force: true });
  });
  await store.write(key, Readable.from(['original']), 8);
  t.mock.method(
    fs,
    'rm',
    async (
      path: Parameters<typeof remove>[0],
      options?: Parameters<typeof remove>[1],
    ) => {
      if (typeof path === 'string' && path.startsWith(trash))
        throw new Error('The delete stopped after detaching the file.');
      await remove(path, options);
    },
  );
  syncBuiltinESMExports();
  await assert.rejects(store.remove(key), /stopped after detaching/);
  assert.equal(await store.size(key), null);
  assert.equal((await fs.readdir(trash)).length, 1);
  t.mock.restoreAll();
  syncBuiltinESMExports();

  const now = new Date();
  await fs.writeFile(
    join(trash, `${now.getTime()}-${randomUUID()}`),
    'old detached archive',
  );
  assert.deepEqual(await removeStaleObjects(store, now, true), {
    objects: 0,
    uploads: 0,
  });
  const later = new Date(now.getTime() + stagingLifetimeMs + 1_000);
  assert.deepEqual(await removeStaleObjects(store, later, true), {
    objects: 2,
    uploads: 0,
  });
  assert.deepEqual(await fs.readdir(trash), []);
});

await test('an archive removal reports a missing destination while the live archive remains', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tidynotebook-detached-missing-'));
  const store = openFileObjectStore(root);
  const key = importKey(randomUUID(), randomUUID(), randomUUID());
  const rename = fs.rename;
  t.after(async () => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await store.write(key, Readable.from(['live']), 4);
  const mock = t.mock.method(
    fs,
    'rename',
    async (
      source: Parameters<typeof rename>[0],
      destination: Parameters<typeof rename>[1],
    ) => {
      assert.equal(typeof destination, 'string');
      await rm(dirname(String(destination)), { recursive: true, force: true });
      await rename(source, destination);
    },
  );
  syncBuiltinESMExports();
  await assert.rejects(store.remove(key), { code: 'ENOENT' });
  assert.equal(await store.size(key), 4);
  mock.mock.restore();
  syncBuiltinESMExports();
  await store.remove(key);
  assert.equal(await store.size(key), null);
});

await test('a repeated deletion name cannot replace another detached archive', async (t) => {
  const root = await mkdtemp(
    join(tmpdir(), 'tidynotebook-detached-collision-'),
  );
  const store = openFileObjectStore(root);
  const first = importKey(randomUUID(), randomUUID(), randomUUID());
  const second = importKey(randomUUID(), randomUUID(), randomUUID());
  const trash = join(root, 'archive-trash');
  const remove = fs.rm;
  t.after(async () => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    store.close();
    await remove(root, { recursive: true, force: true });
  });
  await store.write(first, Readable.from(['first']), 5);
  await store.write(second, Readable.from(['second']), 6);
  const uuid = randomUUID();
  const now = Date.now();
  t.mock.method(crypto, 'randomUUID', () => uuid);
  t.mock.method(Date, 'now', () => now);
  let interrupted = false;
  t.mock.method(
    fs,
    'rm',
    async (
      path: Parameters<typeof remove>[0],
      options?: Parameters<typeof remove>[1],
    ) => {
      if (!interrupted && typeof path === 'string' && path.startsWith(trash)) {
        interrupted = true;
        throw new Error('The first delete stopped after detaching.');
      }
      await remove(path, options);
    },
  );
  syncBuiltinESMExports();
  await assert.rejects(store.remove(first), /first delete stopped/);
  const [firstPath] = await fs.readdir(trash);
  assert.ok(firstPath);
  await store.remove(second);
  assert.deepEqual(await fs.readdir(trash), [firstPath]);
  assert.equal(
    await fs.readFile(join(trash, firstPath, 'contents'), 'utf8'),
    'first',
  );
  assert.equal(await store.size(second), null);
});

await one.app.close();
await two.app.close();
await database.destroy();
await rm(storageRoot, { recursive: true, force: true });
