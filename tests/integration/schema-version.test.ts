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
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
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

await test('a live upgrade waits for account removal before locking reminder tables', async (t) => {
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

  const removal = await openSession(migrationUrl);
  let upgrade: Promise<unknown> | undefined;
  try {
    assert.deepEqual(
      await removal.query('select notesapp_schema_version() as version'),
      [{ version: 66 }],
    );
    await removal.query('begin');
    await removal.query('select notesapp_lock_installation()');
    await removal.query(
      'select scheduled_account_removal from installation_settings',
    );
    upgrade = runMigrations(options).then(
      () => null,
      (error: unknown) => error,
    );
    const deadline = Date.now() + 5000;
    for (;;) {
      const [row] = await removal.query<{ waiting: boolean }>(
        `select exists (
           select 1 from pg_locks
           where locktype = 'advisory' and not granted
             and pg_backend_pid() = any(pg_blocking_pids(pid))
         ) as waiting`,
      );
      if (row?.waiting === true) break;
      assert.ok(
        Date.now() < deadline,
        'migration did not wait on the installation lock',
      );
      await setImmediate();
    }
    await removal.query(
      'lock table notification_deliveries in row exclusive mode nowait',
    );
    await removal.query('commit');
    assert.equal(await upgrade, null);
    assert.deepEqual(
      await removal.query('select notesapp_schema_version() as version'),
      [{ version: requiredSchemaVersion }],
    );
  } finally {
    await removal.close();
    await upgrade;
  }
});
