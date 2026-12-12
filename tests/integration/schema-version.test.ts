/**
 * The database reports the required schema version.
 *
 * `notesapp_schema_version()` is the third copy of the schema version, beside
 * `requiredSchemaVersion` in `migrate.ts` and the journal entry count that
 * `packages/storage-server/src/migrate.test.ts` checks. This test binds the
 * SQL function to the constant against a real migrated database, so the two
 * cannot drift.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import {
  createDocumentService,
  createTestDatabase,
  dropTestDatabase,
  provisionAccounts,
  requiredSchemaVersion,
  runMigrations,
  testAuthPassword,
  testRuntimePassword,
} from '@tidynotebook/storage-server';
import {
  createDisposableDatabase,
  openSession,
  testServerUrl,
} from './support/database.ts';
import { migrationsBefore } from './support/earlier-schema.ts';

const database = await createDisposableDatabase();
const session = await openSession(database.runtimeUrl);

test.after(async () => {
  await session.close();
  await database.destroy();
});

await test('notesapp_schema_version returns the required version', async () => {
  const rows = await session.query<{ version: number }>(
    'select public.notesapp_schema_version() as version',
  );
  assert.equal(rows[0]?.version, requiredSchemaVersion);
});

await test('archive reservations keep the same interface across the schema 71 upgrade', async (t) => {
  const earlier = await migrationsBefore('0070_archive_job_fence');
  t.after(() => earlier.remove());
  const rolling = await createDisposableDatabase({
    migrationsFolder: earlier.folder,
  });
  const admin = await openSession(rolling.migrationUrl);
  const legacy = await openSession(rolling.runtimeUrl);
  const current = await openSession(rolling.runtimeUrl);
  const owner = randomUUID();
  const other = randomUUID();
  const held = randomUUID();
  const reserve = async (id: string, account: string, bytes: number) =>
    (
      await legacy.query<{ state: string; other_disk_bytes: string }>(
        'select * from notesapp_reserve_archive_job($1, $2, 60000, 1, 2, $3)',
        [id, account, bytes],
      )
    )[0];
  try {
    await provisionAccounts(rolling.migrationUrl, [owner, other]);
    await legacy.query("set statement_timeout = '1s'");
    assert.deepEqual(
      await legacy.query('select notesapp_schema_version() as version'),
      [{ version: 70 }],
    );
    assert.equal((await reserve(held, owner, 37))?.state, 'reserved');
    await admin.query('begin');
    try {
      await admin.query('select id from archive_jobs where id = $1 for share', [
        held,
      ]);
      const id = randomUUID();
      assert.deepEqual(await reserve(id, other, 0), {
        state: 'reserved',
        other_disk_bytes: '37',
      });
      await legacy.query('select notesapp_release_archive_job($1)', [id]);
    } finally {
      await admin.query('rollback');
    }

    await runMigrations({
      databaseUrl: rolling.migrationUrl,
      documents: createDocumentService(),
      runtimePassword: testRuntimePassword,
      authPassword: testAuthPassword,
    });
    assert.deepEqual(
      await legacy.query('select notesapp_schema_version() as version'),
      [{ version: requiredSchemaVersion }],
    );
    await admin.query(
      'update archive_jobs set expires_at = clock_timestamp() where id = $1',
      [held],
    );
    await current.query('begin');
    try {
      assert.deepEqual(
        await current.query(
          'select notesapp_hold_archive_job($1, $2) as held',
          [held, owner],
        ),
        [{ held: true }],
      );
      assert.equal((await reserve(randomUUID(), owner, 0))?.state, 'account');
      const id = randomUUID();
      assert.deepEqual(await reserve(id, other, 0), {
        state: 'reserved',
        other_disk_bytes: '37',
      });
      await legacy.query('select notesapp_release_archive_job($1)', [id]);
    } finally {
      await current.query('commit');
    }
    const next = randomUUID();
    assert.equal((await reserve(next, owner, 0))?.state, 'reserved');
    assert.deepEqual(
      await legacy.query(
        'select notesapp_renew_archive_job($1, 60000) as renewed',
        [held],
      ),
      [{ renewed: false }],
    );
  } finally {
    await Promise.all([admin.close(), legacy.close(), current.close()]);
    await rolling.destroy();
  }
});

await test('a schema 72 archive reservation renews after the multipart recovery migration', async (t) => {
  const earlier = await migrationsBefore('0072_archive_multipart_recovery');
  t.after(() => earlier.remove());
  const rolling = await createDisposableDatabase({
    migrationsFolder: earlier.folder,
  });
  t.after(() => rolling.destroy());
  const legacy = await openSession(rolling.runtimeUrl);
  const accountId = randomUUID();
  const leaseId = randomUUID();
  try {
    await provisionAccounts(rolling.migrationUrl, [accountId]);
    assert.deepEqual(
      await legacy.query('select notesapp_schema_version() as version'),
      [{ version: 72 }],
    );
    assert.deepEqual(
      await legacy.query(
        'select state from notesapp_reserve_archive_job($1, $2, 60000, 1, 2, 0)',
        [leaseId, accountId],
      ),
      [{ state: 'reserved' }],
    );
    await runMigrations({
      databaseUrl: rolling.migrationUrl,
      documents: createDocumentService(),
      runtimePassword: testRuntimePassword,
      authPassword: testAuthPassword,
    });
    assert.deepEqual(
      await legacy.query('select notesapp_schema_version() as version'),
      [{ version: requiredSchemaVersion }],
    );
    assert.deepEqual(
      await legacy.query(
        'select notesapp_renew_archive_job($1, 60000) as renewed',
        [leaseId],
      ),
      [{ renewed: true }],
    );
  } finally {
    await legacy.close();
  }
});

await test('schema statements retain a longer configured server deadline', async (t) => {
  const upgrade = await createDisposableDatabase();
  t.after(() => upgrade.destroy());
  const folder = await mkdtemp(
    join(tmpdir(), 'tidynotebook-test-migration-limit-'),
  );
  t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, 'meta'));
  await writeFile(
    join(folder, 'meta', '_journal.json'),
    JSON.stringify({
      entries: [{ tag: 'test_limit', when: Number.MAX_SAFE_INTEGER }],
    }),
  );
  await writeFile(
    join(folder, 'test_limit.sql'),
    `do $$
    begin
      if current_setting('statement_timeout') <> '3min'
        or current_setting('lock_timeout') <> '250ms' then
        raise exception 'the migration has incorrect query limits';
      end if;
      perform pg_sleep(1.1);
    end
    $$;`,
  );
  const address = new URL(upgrade.migrationUrl);
  address.searchParams.set('options', '-c statement_timeout=3min');
  address.searchParams.set('query_timeout', '1000');
  await runMigrations({
    databaseUrl: address.href,
    documents: createDocumentService(),
    runtimePassword: testRuntimePassword,
    authPassword: testAuthPassword,
    migrationsFolder: folder,
  });
});

await test('schema migration retries lock conflicts during a live upgrade', async (t) => {
  const earlier = await migrationsBefore('0066_durable_reminder_delivery');
  t.after(() => earlier.remove());
  const server = testServerUrl();
  const name = `notesapp_test_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const migrationUrl = await createTestDatabase(server, name);
  t.after(() => dropTestDatabase(server, name));
  const options = {
    databaseUrl: migrationUrl,
    documents: createDocumentService(),
    runtimePassword: testRuntimePassword,
    authPassword: testAuthPassword,
  };
  await runMigrations({ ...options, migrationsFolder: earlier.folder });

  const live = await openSession(migrationUrl);
  try {
    await t.test(
      'the migration stops after five attempts and leaves the old schema in place',
      async () => {
        await live.query('begin');
        try {
          await live.query(
            'select scheduled_account_removal from installation_settings',
          );
          await assert.rejects(
            runMigrations(options),
            /schema migrations could not acquire database locks after 5 attempts \(PostgreSQL 55P03\)/,
          );
          assert.deepEqual(
            await live.query('select notesapp_schema_version() as version'),
            [{ version: 66 }],
          );
          await live.query(
            'lock table notification_deliveries in row exclusive mode nowait',
          );
        } finally {
          await live.query('rollback');
        }
      },
    );

    await t.test(
      'a retry commits after the live transaction finishes',
      async () => {
        let upgrade: Promise<unknown> | undefined;
        await live.query('begin');
        try {
          await live.query("set local statement_timeout = '5s'");
          await live.query(
            'select scheduled_account_removal from installation_settings',
          );
          await live.query(
            'lock table notification_attempts in access share mode',
          );
          upgrade = runMigrations(options).then(
            () => null,
            (error: unknown) => error,
          );
          const deadline = Date.now() + 5000;
          for (;;) {
            const [row] = await live.query<{ waiting: boolean }>(
              `select exists (
               select 1 from pg_locks
               where relation = 'notification_attempts'::regclass and not granted
                 and pg_backend_pid() = any(pg_blocking_pids(pid))
             ) as waiting`,
            );
            if (row?.waiting === true) break;
            assert.ok(
              Date.now() < deadline,
              'migration did not reach the blocked reminder table',
            );
            await setImmediate();
          }
          assert.deepEqual(
            await live.query(
              "select pg_try_advisory_xact_lock(hashtext('notesapp:installation')::bigint) as available",
            ),
            [{ available: true }],
          );
          // The old planner can need this second table while it holds attempts.
          await live.query(
            'lock table notification_deliveries in row exclusive mode',
          );
          await live.query('commit');
          assert.equal(await upgrade, null);
          assert.deepEqual(
            await live.query('select notesapp_schema_version() as version'),
            [{ version: requiredSchemaVersion }],
          );
        } finally {
          await live.query('rollback');
          await upgrade;
        }
      },
    );

    await t.test(
      'a deadlock restarts the full schema transaction',
      async (attempt) => {
        const folder = await mkdtemp(
          join(tmpdir(), 'tidynotebook-test-deadlock-'),
        );
        attempt.after(() => rm(folder, { recursive: true, force: true }));
        await mkdir(join(folder, 'meta'));
        await writeFile(
          join(folder, 'meta', '_journal.json'),
          JSON.stringify({
            entries: [{ tag: 'test_deadlock', when: Number.MAX_SAFE_INTEGER }],
          }),
        );
        // Sequence increments survive rollback, so only the first attempt fails.
        await live.query('create sequence test_deadlock_attempts');
        await writeFile(
          join(folder, 'test_deadlock.sql'),
          `create table test_deadlock_result (id integer);
         --> statement-breakpoint
         do $$
         begin
           if nextval('test_deadlock_attempts') = 1 then
             raise exception 'deadlock in test migration' using errcode = '40P01';
           end if;
         end
         $$;`,
        );
        await runMigrations({ ...options, migrationsFolder: folder });
        assert.deepEqual(
          await live.query(
            'select last_value::int as attempts from test_deadlock_attempts',
          ),
          [{ attempts: 2 }],
        );
      },
    );
  } finally {
    await live.close();
  }
});
