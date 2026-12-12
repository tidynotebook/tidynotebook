/**
 * The connection pools of this server against a real PostgreSQL service.
 *
 * `openPool` in `packages/storage-server/src/pool.ts` holds two rules: an
 * idle connection that the database ends does not stop the process, and a
 * pool that ends has closed every connection. Every store and the identity
 * pool open their pool there, so this file drives each of them too.
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { OperationalError, updateWorkspace } from '@tidynotebook/core';
import { createAuthPool, loadServerConfig } from '@tidynotebook/server';
import {
  createDocumentService,
  isDatabaseUnavailable,
  openAttachmentStore,
  openFileObjectStore,
  openIdentityStore,
  openPool,
  openWorkspaceStore,
  runtimeRole,
  setPoolObserver,
} from '@tidynotebook/storage-server';
import {
  createDisposableDatabase,
  memberActor,
  openSession,
  seedWorkspace,
  testServerUrl,
} from './support/database.ts';

const database = await createDisposableDatabase();

/** Ends every session of the test database, as a restart of the server does. */
async function endEverySession(): Promise<void> {
  const admin = await openSession(testServerUrl());
  try {
    await admin.query(
      'select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid() and usename is not null',
      [database.name],
    );
  } finally {
    await admin.close();
  }
}

/** Resolves when one client of a pool has closed its connection. */
function closeOf(client: pg.Client): Promise<void> {
  return new Promise((resolve) => client.once('end', () => resolve()));
}

await test('an ended pool has closed every connection it opened', async () => {
  const pool = openPool({ connectionString: database.runtimeUrl, max: 3 });
  const held = await Promise.all([
    pool.connect(),
    pool.connect(),
    pool.connect(),
  ]);
  const closed = new Set<pg.PoolClient>();
  for (const client of held)
    void closeOf(client).then(() => closed.add(client));
  for (const client of held) client.release();
  await pool.end();
  // A drop of the database right now ends no session that a client of this
  // pool still holds.
  assert.equal(closed.size, held.length);
});

await test('a pool keeps working after the database ends an idle connection', async () => {
  const pool = openPool({ connectionString: database.runtimeUrl, max: 1 });
  try {
    const client = await pool.connect();
    const gone = closeOf(client);
    client.release();
    await endEverySession();
    await gone;
    const answer = await pool.query<{ one: number }>('select 1 as one');
    assert.equal(answer.rows[0]?.one, 1);
  } finally {
    await pool.end();
  }
});

await test('a pool keeps working after the database ends a checked-out connection', async () => {
  const pool = openPool({ connectionString: database.runtimeUrl, max: 1 });
  try {
    const client = await pool.connect();
    try {
      const gone = closeOf(client);
      await endEverySession();
      await gone;
      await assert.rejects(client.query('select 1'));
    } finally {
      client.release();
    }
    assert.equal((await pool.query('select 1')).rowCount, 1);
  } finally {
    await pool.end();
  }
});

await test('a pool honors the read deadline configured in the database URL', async () => {
  const address = new URL(database.runtimeUrl);
  address.searchParams.set('query_timeout', '3000');
  const pool = openPool({ connectionString: address.href, max: 1 });
  try {
    assert.equal((await pool.query('select pg_sleep(1.1)')).rowCount, 1);
  } finally {
    await pool.end();
  }
});

await test('the commit batch has a per-statement budget and clears local limits before hints', async (t) => {
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  const actor = memberActor(accountId, workspaceId);
  const store = openWorkspaceStore(
    database.runtimeUrl,
    createDocumentService(),
  );
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let slowCommit = false;
  let stallHint = false;
  let stalledAt: number | undefined;
  let delayed = false;
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const input = args[0];
      const sql =
        input !== null && typeof input === 'object' && 'text' in input
          ? input.text
          : input;
      if (
        typeof sql === 'string' &&
        sql.includes("current_setting('notesapp.sync_hints'")
      ) {
        const replacement = slowCommit
          ? `select pg_sleep(0.58), '' as mark; select pg_sleep(0.58); commit`
          : `select '${workspaceId}' as mark; commit`;
        if (slowCommit) delayed = true;
        if (input !== null && typeof input === 'object')
          Reflect.set(input, 'text', replacement);
        else args[0] = replacement;
      }
      if (
        stallHint &&
        typeof sql === 'string' &&
        sql.includes("pg_notify('notesapp_sync', hint)")
      ) {
        stalledAt = performance.now();
        this.connection.stream.pause();
      }
      return Reflect.apply(query, this, args);
    },
  );
  try {
    await t.test(
      'two statements can each use their budget in one round trip',
      async () => {
        slowCommit = true;
        try {
          assert.equal(
            await store.transact(actor, workspaceId, async () => true),
            true,
          );
          assert.equal(delayed, true);
        } finally {
          slowCommit = false;
        }
      },
    );
    await t.test(
      'a stalled hint uses the session limit after commit',
      async () => {
        stallHint = true;
        assert.equal(
          await store.transact(actor, workspaceId, async () => true, {
            workload: 'changeset',
          }),
          true,
        );
        assert.ok(stalledAt !== undefined);
        assert.ok(performance.now() - stalledAt < 3000);
      },
    );
  } finally {
    await store.close();
  }
});

await test('the client waits for a configured server statement timeout', async () => {
  const address = new URL(database.runtimeUrl);
  address.searchParams.set('statement_timeout', '1600');
  const pool = openPool({ connectionString: address.href, max: 1 });
  try {
    assert.equal((await pool.query('select pg_sleep(1.1)')).rowCount, 1);
    await assert.rejects(
      pool.query('select pg_sleep(3)'),
      (error) => error instanceof pg.DatabaseError && error.code === '57014',
    );
    assert.equal((await pool.query('select 1')).rowCount, 1);
  } finally {
    await pool.end();
  }
});

await test('the client waits for the server timeout set through startup options', async () => {
  const address = new URL(database.runtimeUrl);
  address.searchParams.set('options', '-c statement_timeout=1600ms');
  const pool = openPool({ connectionString: address.href, max: 1 });
  const client = await pool.connect();
  try {
    assert.equal((await client.query('select pg_sleep(1.1)')).rowCount, 1);
    await assert.rejects(
      client.query('select pg_sleep(3)'),
      (error) => error instanceof pg.DatabaseError && error.code === '57014',
    );
    assert.equal((await client.query('select 1')).rowCount, 1);
  } finally {
    client.release();
    await pool.end();
  }
});

await test('a bind mismatch on a working connection is a SQL error', async () => {
  const pool = openPool({ connectionString: database.runtimeUrl, max: 1 });
  const client = await pool.connect();
  try {
    await assert.rejects(client.query('select $1::int', [1, 2]), (error) => {
      assert.ok(error instanceof pg.DatabaseError);
      assert.equal(error.code, '08P01');
      assert.equal(isDatabaseUnavailable(error), false);
      return true;
    });
    assert.equal((await client.query('select 1')).rowCount, 1);
  } finally {
    client.release();
    await pool.end();
  }
});

await test('the default deadline lets PostgreSQL cancel a long control query', async () => {
  const pool = openPool({ connectionString: database.runtimeUrl, max: 1 });
  const client = await pool.connect();
  try {
    await assert.rejects(
      client.query('select pg_sleep(1.1)'),
      (error) => error instanceof pg.DatabaseError && error.code === '57014',
    );
    assert.equal((await client.query('select 1')).rowCount, 1);
  } finally {
    client.release();
    await pool.end();
  }
});

await test('a shorter configured client deadline also shortens the default server deadline', async () => {
  const address = new URL(database.runtimeUrl);
  address.searchParams.set('query_timeout', '350');
  const pool = openPool({ connectionString: address.href, max: 1 });
  const client = await pool.connect();
  try {
    await assert.rejects(
      client.query('select pg_sleep(0.5)'),
      (error) => error instanceof pg.DatabaseError && error.code === '57014',
    );
    assert.equal((await client.query('select 1')).rowCount, 1);
  } finally {
    client.release();
    await pool.end();
  }
});

await test('a server timeout at the integer limit does not overflow the client timer', async () => {
  const address = new URL(database.runtimeUrl);
  address.searchParams.set('statement_timeout', '2147483647');
  const pool = openPool({ connectionString: address.href, max: 1 });
  try {
    assert.equal((await pool.query('select pg_sleep(0.015)')).rowCount, 1);
  } finally {
    await pool.end();
  }
});

await test('a denied connection is unavailable but a denied setup or statement keeps its SQL class', async () => {
  const admin = await openSession(database.migrationUrl);
  const pool = openPool({ connectionString: database.runtimeUrl, max: 1 });
  const denied = "do $$ begin raise exception using errcode = '42501'; end $$";
  const setup = openPool({
    connectionString: database.runtimeUrl,
    max: 1,
    onConnect: async (client) => {
      await client.query(denied);
    },
  });
  const permissionError = (available: boolean) => (error: unknown) => {
    assert.ok(error instanceof pg.DatabaseError);
    assert.equal(error.code, '42501');
    assert.equal(isDatabaseUnavailable(error), !available);
    return true;
  };
  const name = `"${database.name}"`;
  try {
    await admin.query(
      `revoke connect on database ${name} from public, ${runtimeRole}`,
    );
    try {
      await assert.rejects(pool.connect(), permissionError(false));
    } finally {
      await admin.query(`grant connect on database ${name} to public`);
    }
    await assert.rejects(setup.connect(), permissionError(true));
    const client = await pool.connect();
    try {
      await assert.rejects(client.query(denied), permissionError(true));
      assert.equal((await client.query('select 1')).rowCount, 1);
    } finally {
      client.release();
    }
  } finally {
    await Promise.all([admin.close(), pool.end(), setup.end()]);
  }
});

await test('readiness preserves socket and TCP connections with fixed timeouts', async (t) => {
  await using cleanup = new AsyncDisposableStack();
  const dir = await mkdtemp(join(tmpdir(), 'tidynotebook-pg-'));
  cleanup.defer(() => rm(dir, { recursive: true, force: true }));
  const tcp = new URL(database.runtimeUrl);
  const port = Number(tcp.port || 5432);
  await using listener = createServer((socket) => {
    const upstream = createConnection({ host: tcp.hostname, port });
    socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy());
    upstream.on('error', () => socket.destroy());
    upstream.on('close', () => socket.destroy());
    socket.pipe(upstream).pipe(socket);
  });
  listener.listen(join(dir, `.s.PGSQL.${String(port)}`));
  await once(listener, 'listening');

  tcp.searchParams.set('statement_timeout', '0');
  tcp.searchParams.set('query_timeout', '1500');
  const socketUrl = `postgresql://${tcp.username}:${tcp.password}@${tcp.pathname}?host=${encodeURIComponent(dir)}&port=${String(port)}&${tcp.searchParams.toString()}`;
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let slow = false;
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      if (
        slow &&
        args[0] === 'select public.notesapp_schema_version() as version'
      )
        args[0] =
          'select public.notesapp_schema_version() as version from pg_sleep(0.55)';
      return Reflect.apply(query, this, args);
    },
  );
  for (const address of [socketUrl, tcp.href]) {
    const store = openWorkspaceStore(address, createDocumentService());
    try {
      const healthy = await store.probeDatabase();
      assert.equal(healthy.reachable, true);
      assert.ok(healthy.schemaVersion);
      slow = true;
      assert.deepEqual(await store.probeDatabase(), {
        reachable: true,
        schemaVersion: null,
      });
    } finally {
      slow = false;
      await store.close();
    }
  }
});

await test('workspace writes use the lock allowance even with a one-second client timeout', async (t) => {
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  const address = new URL(database.runtimeUrl);
  address.searchParams.set('query_timeout', '1000');
  const store = openWorkspaceStore(address.href, createDocumentService());
  const identity = openIdentityStore(address.href);
  const directory = await mkdtemp(
    join(tmpdir(), 'tidynotebook-pg-attachments-'),
  );
  const objects = openFileObjectStore(directory);
  const attachments = openAttachmentStore(address.href, objects);
  const actor = memberActor(accountId, workspaceId);
  const held = await openSession(database.migrationUrl);
  try {
    const query: unknown = Reflect.get(pg.Client.prototype, 'query');
    assert.ok(typeof query === 'function');
    const writeAttachment = () =>
      attachments.saveTemporaryAttachment(actor, workspaceId, {
        id: randomUUID(),
        digest: 'a'.repeat(64),
        size: 1n,
        mediaType: 'image/png',
        width: 1,
        height: 1,
      });
    for (const [name, write] of [
      [
        'content write',
        () => store.transact(actor, workspaceId, async () => true),
      ],
      [
        'workspace rename',
        () => updateWorkspace(identity, actor, workspaceId, 'Renamed'),
      ],
      ['attachment write', writeAttachment],
    ] as const) {
      await t.test(name, async (context) => {
        await held.query('begin');
        await held.query(
          'select pg_advisory_xact_lock(hashtext($1::text)::bigint)',
          [workspaceId],
        );
        const started = Promise.withResolvers<void>();
        context.mock.method(
          pg.Client.prototype,
          'query',
          function (this: pg.Client, ...args: unknown[]) {
            if (
              typeof args[0] === 'string' &&
              args[0].includes('pg_advisory_xact_lock')
            )
              started.resolve();
            return Reflect.apply(query, this, args);
          },
        );
        const pending = write();
        try {
          await Promise.race([
            started.promise,
            pending.then(() =>
              assert.fail('The write finished before taking the lock.'),
            ),
          ]);
          await delay(1150);
        } finally {
          await held.query('rollback');
        }
        const result = await pending;
        if (name === 'workspace rename')
          assert.deepEqual(result, {
            ok: true,
            value: {
              workspaceId,
              name: 'Renamed',
              role: 'owner',
              personal: false,
            },
          });
      });
    }
  } finally {
    await held.close();
    await Promise.all([store.close(), identity.close(), attachments.close()]);
    objects.close();
    await rm(directory, { recursive: true, force: true });
  }
});

await test('the sync feed reports a disconnect between statements as unavailable', async (context) => {
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  let disconnected: Promise<void> | undefined;
  context.mock.method(
    pg.Pool.prototype,
    'emit',
    function (this: pg.Pool, event: string | symbol, ...values: unknown[]) {
      const client = values[0];
      if (event === 'connect' && client instanceof pg.Client)
        disconnected = closeOf(client);
      return EventEmitter.prototype.emit.call(this, event, ...values);
    },
  );
  const store = openWorkspaceStore(
    database.runtimeUrl,
    createDocumentService(),
  );
  const actor = memberActor(accountId, workspaceId);
  try {
    await assert.rejects(
      store.transact(actor, workspaceId, async (tx) => {
        assert.ok(disconnected);
        await endEverySession();
        await disconnected;
        return tx.syncChanges('0', 1);
      }),
      (error) =>
        error instanceof OperationalError && error.kind === 'unavailable',
    );
    assert.equal(
      await store.transact(actor, workspaceId, async () => true),
      true,
    );
  } finally {
    await store.close();
  }
});

await test('a failed connection preserves the first transaction error', async (context) => {
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  let client: pg.Client | undefined;
  context.mock.method(
    pg.Pool.prototype,
    'emit',
    function (this: pg.Pool, event: string | symbol, ...values: unknown[]) {
      if (event === 'connect' && values[0] instanceof pg.Client)
        client = values[0];
      return EventEmitter.prototype.emit.call(this, event, ...values);
    },
  );
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let failRollback = false;
  context.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      if (failRollback && this === client && args[0] === 'rollback') {
        const failure = new Error('Test connection stopped on rollback.');
        this.emit('error', failure);
        throw failure;
      }
      return Reflect.apply(query, this, args);
    },
  );
  const store = openWorkspaceStore(
    database.runtimeUrl,
    createDocumentService(),
  );
  const actor = memberActor(accountId, workspaceId);
  try {
    failRollback = true;
    const first = new Error('Test callback failed.');
    await assert.rejects(
      store.transact(actor, workspaceId, async () => {
        throw first;
      }),
      (error) => error === first,
    );
    failRollback = false;
    await assert.rejects(
      store.transact(actor, workspaceId, async () => {
        assert.ok(client);
        const gone = closeOf(client);
        await endEverySession();
        await gone;
        throw first;
      }),
      (error) => error === first,
    );
    await assert.rejects(
      store.transact(actor, workspaceId, async () => {
        assert.ok(client);
        try {
          await client.query('select )');
        } catch (error) {
          assert.ok(error instanceof pg.DatabaseError);
          assert.equal(error.code, '42601');
          const gone = closeOf(client);
          await endEverySession();
          await gone;
          throw error;
        }
      }),
      (error) =>
        error instanceof OperationalError &&
        error.kind === 'unexpected' &&
        error.cause instanceof Error &&
        error.cause.message.includes('42601'),
    );
    assert.equal(
      await store.transact(actor, workspaceId, async () => true),
      true,
    );
  } finally {
    await store.close();
  }
});

await test('every pool of the server survives the end of its idle connections', async (context) => {
  const closed: Promise<void>[] = [];
  // Observe the real clients of all three stores without replacing a query.
  context.mock.method(
    pg.Pool.prototype,
    'emit',
    function (this: pg.Pool, event: string | symbol, ...values: unknown[]) {
      const client = values[0];
      if (event === 'connect' && client instanceof pg.Client)
        closed.push(closeOf(client));
      return EventEmitter.prototype.emit.call(this, event, ...values);
    },
  );
  const identity = openIdentityStore(database.runtimeUrl, { poolSize: 2 });
  const content = openWorkspaceStore(
    database.runtimeUrl,
    createDocumentService(),
    { poolSize: 2 },
  );
  const auth = createAuthPool(
    loadServerConfig({
      TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
      TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
      TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
      TIDYNOTEBOOK_STORAGE_ROOT: '/tmp',
      TIDYNOTEBOOK_AUTH_SECRET: 'pool-test-secret-value-0123456789abcdef',
      TIDYNOTEBOOK_LOG_LEVEL: 'silent',
      TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
      TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
      TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
    }),
  );
  try {
    await identity.hasAccount();
    assert.equal((await content.probeDatabase()).reachable, true);
    await auth.query('select 1');
    assert.equal(closed.length, 3, 'Each store opens its real client.');
    const gone = Promise.all(closed);
    await endEverySession();
    await gone;
    // Each read takes a new connection, and the process is still here.
    assert.equal(await identity.hasAccount(), false);
    assert.equal((await content.probeDatabase()).reachable, true);
    assert.equal((await auth.query('select 1 as one')).rowCount, 1);
  } finally {
    await auth.end();
    await content.close();
    await identity.close();
  }
});

await test('a report of a reused connection names the request that used it', async () => {
  // One client serves both requests. Its socket belongs to the first one,
  // and the driver answers there, so a report without the caller's context
  // would name the first request.
  const requests = new AsyncLocalStorage<string>();
  const reports: { kind: string; request: string | undefined }[] = [];
  setPoolObserver({
    checkout: () => {
      reports.push({ kind: 'checkout', request: requests.getStore() });
    },
    queryStart: () => (fault) => {
      reports.push({
        kind: fault ?? 'ok',
        request: requests.getStore(),
      });
    },
  });
  const pool = openPool({
    connectionString: database.runtimeUrl,
    poolName: 'identity',
    max: 1,
  });
  try {
    const held = await requests.run('first', () => pool.connect());
    await requests.run('first', () => held.query('select 1'));
    const waiting = requests.run('second', () => pool.connect());
    held.release();
    const client = await waiting;
    reports.length = 0;
    await requests.run('second', () =>
      assert.rejects(client.query('select 1 / 0')),
    );
    client.release();
    assert.deepEqual(reports, [{ kind: 'other', request: 'second' }]);
    reports.length = 0;
    await requests.run('third', () =>
      assert.rejects(pool.query('select 1 / 0')),
    );
    assert.deepEqual(
      reports.map((report) => report.request),
      reports.map(() => 'third'),
    );
    assert.deepEqual(
      reports.map((report) => report.kind),
      ['checkout', 'other'],
    );
  } finally {
    setPoolObserver(null);
    await pool.end();
  }
});

await test('a queued checkout reports in the context of its caller', async () => {
  const requests = new AsyncLocalStorage<string>();
  const checkouts: (string | undefined)[] = [];
  setPoolObserver({
    checkout: () => checkouts.push(requests.getStore()),
    queryStart: () => () => {},
  });
  const pool = openPool({
    connectionString: database.runtimeUrl,
    poolName: 'identity',
    max: 1,
  });
  try {
    const held = await requests.run('first', () => pool.connect());
    const waiting = requests.run('second', () => pool.connect());
    // The release of the first request hands its client to the second.
    held.release();
    (await waiting).release();
    assert.deepEqual(checkouts, ['first', 'second']);
  } finally {
    setPoolObserver(null);
    await pool.end();
  }
});

await test('a queued pool query runs and reports in the context of its caller', async () => {
  // `pool.query()` checks out through a callback. The release of the first
  // request runs that callback, so without the saved scope the query and its
  // fault would name the first request.
  const requests = new AsyncLocalStorage<string>();
  const reports: { kind: string; request: string | undefined }[] = [];
  setPoolObserver({
    checkout: () => {
      reports.push({ kind: 'checkout', request: requests.getStore() });
    },
    queryStart: () => (fault) => {
      reports.push({ kind: fault ?? 'ok', request: requests.getStore() });
    },
  });
  const pool = openPool({
    connectionString: database.runtimeUrl,
    poolName: 'identity',
    max: 1,
  });
  try {
    const held = await requests.run('first', () => pool.connect());
    reports.length = 0;
    const queued = requests.run('second', () =>
      assert.rejects(pool.query('select 1 / 0')),
    );
    held.release();
    await queued;
    assert.deepEqual(reports, [
      { kind: 'checkout', request: 'second' },
      { kind: 'other', request: 'second' },
    ]);
  } finally {
    setPoolObserver(null);
    await pool.end();
  }
});

await test('a slow COMMIT finishes after the deadline of other statements and is reported', async () => {
  const faults: string[] = [];
  const slow: { pool: string; verb: string; durationMs: number }[] = [];
  setPoolObserver({
    checkout: () => {},
    queryStart: () => (fault) => {
      if (fault !== null) faults.push(fault);
    },
    slowWrite: (pool, verb, durationMs) => {
      slow.push({ pool, verb, durationMs });
    },
  });
  const pool = openPool({
    connectionString: database.runtimeUrl,
    poolName: 'identity',
    max: 1,
  });
  try {
    const client = await pool.connect();
    try {
      await client.query('begin');
      // The client deadline does not know this server limit, so the batch
      // below keeps the standard client deadline of about one second.
      await client.query("set local statement_timeout = '4s'");
      await client.query({ text: 'select pg_sleep(2.5); commit' });
    } finally {
      client.release();
    }
    assert.deepEqual(faults, []);
    assert.equal(slow.length, 1);
    assert.equal(slow[0]?.pool, 'identity');
    assert.equal(slow[0]?.verb, 'commit');
    assert.ok((slow[0]?.durationMs ?? 0) > 2_000);
  } finally {
    setPoolObserver(null);
    await pool.end();
  }
});

await test('a slow write outside a transaction gets the write deadline, and a slow read does not', async () => {
  const faults: string[] = [];
  const slow: { pool: string; verb: string; durationMs: number }[] = [];
  setPoolObserver({
    checkout: () => {},
    queryStart: () => (fault) => {
      if (fault !== null) faults.push(fault);
    },
    slowWrite: (pool, verb, durationMs) => {
      slow.push({ pool, verb, durationMs });
    },
  });
  const pool = openPool({
    connectionString: database.migrationUrl,
    poolName: 'coordination',
    max: 1,
  });
  try {
    const client = await pool.connect();
    try {
      // The client deadline does not know this server limit, so each
      // statement below keeps the client deadline of its class. The owner
      // role connects, because the runtime role cannot create a table.
      await client.query("set statement_timeout = '4s'");
      await client.query('create temporary table slow_write (n int)');
      await client.query({
        text: 'insert into slow_write select 1 from pg_sleep(2.5)',
      });
      assert.deepEqual(faults, []);
      assert.equal(slow.length, 1);
      assert.equal(slow[0]?.pool, 'coordination');
      assert.equal(slow[0]?.verb, 'insert');
      assert.ok((slow[0]?.durationMs ?? 0) > 2_000);
    } finally {
      client.release();
    }
    const reader = await pool.connect();
    try {
      await reader.query("set statement_timeout = '4s'");
      await assert.rejects(reader.query('select pg_sleep(2.5)'));
    } finally {
      reader.release();
    }
    assert.deepEqual(faults, ['client_deadline']);
    assert.equal(slow.length, 1);
  } finally {
    setPoolObserver(null);
    await pool.end();
  }
});

await database.destroy();
