/**
 * Two migration runs of one cluster do not block each other.
 *
 * Every browser worker owns its own database, and each of those databases
 * takes the migrations at the same moment. The migration advisory lock
 * belongs to one database, but the runtime role and the identity role are
 * cluster wide objects, so both runs write the same catalog row. This test
 * starts the two runs together and proves that both of them finish.
 *
 * Start the service first:
 *
 * ```sh
 * sudo -n docker compose -f compose.test.yaml up -d --wait
 * ```
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  createDocumentService,
  createTestDatabase,
  dropTestDatabase,
  requiredSchemaVersion,
  runMigrations,
  testAuthPassword,
  testRuntimePassword,
} from '@notesapp/storage-server';
import {
  createDisposableDatabase,
  openSession,
  testServerUrl,
} from './support/database.ts';

const serverUrl = testServerUrl();
const names = [0, 1].map(
  () => `notesapp_test_${randomUUID().replaceAll('-', '').slice(0, 16)}`,
);
const urls = await Promise.all(
  names.map(async (name) => await createTestDatabase(serverUrl, name)),
);

test.after(async () => {
  for (const name of names) await dropTestDatabase(serverUrl, name);
});

await test('two databases of one cluster migrate together', async () => {
  const runs = urls.map(
    async (databaseUrl) =>
      await runMigrations({
        documents: createDocumentService(),
        databaseUrl,
        runtimePassword: testRuntimePassword,
        authPassword: testAuthPassword,
      }),
  );
  const results = await Promise.allSettled(runs);
  const refused = results.flatMap((result) =>
    result.status === 'rejected' ? [String(result.reason)] : [],
  );
  assert.deepEqual(refused, []);

  for (const databaseUrl of urls) {
    const session = await openSession(databaseUrl);
    try {
      const rows = await session.query<{ version: number }>(
        'select public.notesapp_schema_version() as version',
      );
      assert.equal(rows[0]?.version, requiredSchemaVersion);
    } finally {
      await session.close();
    }
  }
});

await test('a competing migration retries PostgreSQL timeouts while the lock is held', async (t) => {
  const database = await createDisposableDatabase();
  t.after(() => database.destroy());
  const url = database.migrationUrl;
  const held = await openSession(url);
  const key = '6178626538595505297';
  const lockSql = 'select pg_advisory_lock($1::bigint)';
  await held.query(lockSql, [key]);
  const address = new URL(url);
  address.searchParams.set('statement_timeout', '1000');
  address.searchParams.set('query_timeout', '1000');
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  const retry = Promise.withResolvers<boolean>();
  let attempts = 0;
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      if (args[0] === lockSql) {
        attempts += 1;
        if (attempts === 2)
          throw Object.assign(new Error('Test statement timeout.'), {
            code: '57014',
          });
        if (attempts === 3) retry.resolve(true);
      }
      return Reflect.apply(query, this, args);
    },
  );
  const run = runMigrations({
    documents: createDocumentService(),
    databaseUrl: address.href,
    runtimePassword: testRuntimePassword,
    authPassword: testAuthPassword,
  }).then(
    () => null,
    (error: unknown) => error,
  );
  try {
    assert.equal(
      await Promise.race([
        retry.promise,
        run.then(() => false),
        delay(9000, false, { ref: false }),
      ]),
      true,
      'migration did not retry while the other run held the lock',
    );
  } finally {
    await held.close();
    await run;
  }
  const failure = await run;
  assert.equal(failure, null, String(failure));
});

await test('losing the migration lock stops data maintenance', async (t) => {
  const database = await createDisposableDatabase();
  const guard = await openSession(database.migrationUrl);
  await guard.query('begin');
  await guard.query('lock table contents in access exclusive mode');
  const control = await openSession(database.migrationUrl);
  t.after(async () => {
    await control.close();
    await database.destroy();
  });
  const portableStarted = Promise.withResolvers<void>();
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let lockPid: unknown;
  let documentReads = 0;
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = args[0];
      if (sql === 'select pg_advisory_lock($1::bigint)')
        lockPid = Reflect.get(this, 'processID');
      if (typeof sql === 'string') {
        if (
          sql.includes(
            "join memberships m on m.workspace_id = f.workspace_id and m.role = 'owner'",
          )
        )
          portableStarted.resolve();
        if (sql.includes('select 1 from note_documents d')) documentReads += 1;
      }
      return Reflect.apply(query, this, args);
    },
  );
  const options = {
    documents: createDocumentService(),
    databaseUrl: database.migrationUrl,
    runtimePassword: testRuntimePassword,
    authPassword: testAuthPassword,
  };
  const run = runMigrations(options).then(
    () => null,
    (error: unknown) => error,
  );
  try {
    assert.equal(
      await Promise.race([
        portableStarted.promise.then(() => true),
        run.then(() => false),
        delay(5000, false, { ref: false }),
      ]),
      true,
      'portable Markdown migration did not start',
    );
    assert.equal(typeof lockPid, 'number');
    const terminated = await control.query<{ stopped: boolean }>(
      'select pg_terminate_backend($1, 2000) as stopped',
      [lockPid],
    );
    assert.equal(terminated[0]?.stopped, true);
  } finally {
    await guard.close();
    await run;
  }
  assert.match(String(await run), /terminat|connection/i);
  assert.equal(documentReads, 0);
  await runMigrations(options);
  assert.equal(documentReads, 1);
});
