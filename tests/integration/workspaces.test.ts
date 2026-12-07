/**
 * The workspace rules under the runtime role.
 *
 * Record 0051 states that an account always keeps one workspace, and it puts
 * the rule in two places: the use case in `packages/core` answers the person
 * with a typed refusal, and `notesapp_delete_workspace` refuses the same call
 * so a caller that reaches the store without the use case is refused as well.
 * This file drives both, against the real database.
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
import pg from 'pg';
import {
  acceptWithDocuments,
  defaultWorkspaceErasureOptions,
  deleteWorkspace,
  listWorkspaces,
  runWorkspaceErasure,
  type WorkspaceErasureReport,
  updateWorkspaceIcon,
} from '@notesapp/core';
import {
  createDocumentService,
  openIdentityStore,
  openWorkspaceStore,
  type IdentityStoreHandle,
  type WorkspaceStoreHandle,
} from '@notesapp/storage-server';
import {
  changeset,
  createDisposableDatabase,
  memberActor,
  openSession,
  revision,
  seedWorkspace,
  type TestDatabase,
} from './support/database.ts';

const database: TestDatabase = await createDisposableDatabase();
const store: IdentityStoreHandle = openIdentityStore(database.runtimeUrl, {
  poolSize: 4,
});
const content: WorkspaceStoreHandle = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  { poolSize: 4 },
);

/**
 * Every table that still holds a row of one workspace, with its count.
 *
 * The list of tables comes from the catalog, so a table that a later
 * migration adds is checked too, and a delete that forgets it fails here.
 */
async function rowsLeftIn(
  workspaceId: string,
): Promise<Readonly<Record<string, number>>> {
  const session = await openSession(database.migrationUrl);
  try {
    const tables = await session.query<{ table_name: string }>(
      `select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'workspace_id'
        order by table_name`,
    );
    const left: Record<string, number> = {};
    for (const { table_name: table } of tables) {
      const rows = await session.query<{ total: number }>(
        `select count(*)::int as total from public.${table} where workspace_id = $1`,
        [workspaceId],
      );
      const total = rows[0]?.total ?? 0;
      if (total > 0) left[table] = total;
    }
    const own = await session.query<{ total: number }>(
      'select count(*)::int as total from public.workspaces where id = $1',
      [workspaceId],
    );
    if ((own[0]?.total ?? 0) > 0) left['workspaces'] = own[0]?.total ?? 0;
    return left;
  } finally {
    await session.close();
  }
}

/** How many workspace rows the database still holds for these identifiers. */
async function survivingWorkspaces(
  ids: readonly string[],
): Promise<readonly string[]> {
  const session = await openSession(database.migrationUrl);
  try {
    const rows = await session.query<{ id: string }>(
      'select id from workspaces where id = any($1::uuid[]) order by id',
      [[...ids]],
    );
    return rows.map((row) => row.id);
  } finally {
    await session.close();
  }
}

/** Erases every queued workspace, one row per batch to exercise batching. */
async function eraseQueued(
  report: Partial<WorkspaceErasureReport> = {},
): Promise<void> {
  await runWorkspaceErasure(
    store,
    {
      queue: report.queue ?? (() => undefined),
      overdue: report.overdue ?? (() => undefined),
      failed:
        report.failed ??
        ((errorClass) => assert.fail(`an erase batch failed: ${errorClass}`)),
    },
    { ...defaultWorkspaceErasureOptions, batchRows: 1, budgetMs: 60_000 },
  );
}

await test('the use case refuses the last workspace of an account', async () => {
  const accountId = randomUUID();
  const only = randomUUID();
  await seedWorkspace(database, only, [{ accountId, role: 'owner' }]);

  const refused = await deleteWorkspace(
    store,
    memberActor(accountId, only),
    only,
  );
  assert.equal(refused.ok, false);
  assert.equal(refused.ok ? '' : refused.error.code, 'forbidden');
  assert.deepEqual(await survivingWorkspaces([only]), [only]);
});

await test('the database refuses the last workspace when the use case is bypassed', async () => {
  // This is the second lock of record 0051. The call goes straight to the
  // store transaction and never reaches `deleteWorkspace`, so only the SQL
  // function stands between the caller and the deletion.
  const accountId = randomUUID();
  const only = randomUUID();
  await seedWorkspace(database, only, [{ accountId, role: 'owner' }]);

  const actor = memberActor(accountId, only);
  await assert.rejects(
    () => store.workspace(actor, only, (tx) => tx.destroy()),
    (error: unknown) =>
      error instanceof Error && /last workspace/.test(error.message),
  );
  assert.deepEqual(await survivingWorkspaces([only]), [only]);
});

await test('an owner deletes a workspace while a second one remains', async () => {
  const accountId = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  await seedWorkspace(database, first, [{ accountId, role: 'owner' }]);
  await seedWorkspace(database, second, [{ accountId, role: 'owner' }]);

  const removed = await deleteWorkspace(
    store,
    memberActor(accountId, first),
    first,
  );
  assert.equal(removed.ok, true, JSON.stringify(removed));
  await eraseQueued();
  assert.deepEqual(await survivingWorkspaces([first, second].sort()), [second]);

  // The account keeps exactly the workspace that survived, so the client has
  // somewhere to go after the delete.
  const listed = await listWorkspaces(store, memberActor(accountId, second));
  assert.equal(listed.ok, true);
  assert.deepEqual(
    listed.ok ? listed.value.workspaces.map((entry) => entry.workspaceId) : [],
    [second],
  );
});

// The delete function removes every row of the workspace in one statement,
// so a large workspace can pass the 850 ms limit of a standard request.
await test('a workspace delete that takes longer than a standard statement completes', async (t) => {
  const accountId = randomUUID();
  const doomed = randomUUID();
  const kept = randomUUID();
  await seedWorkspace(database, doomed, [{ accountId, role: 'owner' }]);
  await seedWorkspace(database, kept, [{ accountId, role: 'owner' }]);

  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let slowed = false;
  const slowDelete = t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = args[0];
      if (
        typeof sql === 'string' &&
        sql.includes('notesapp_delete_workspace(')
      ) {
        slowed = true;
        args[0] = `${sql}, pg_sleep(1.1)`;
      }
      return Reflect.apply(query, this, args);
    },
  );
  const removed = await deleteWorkspace(
    store,
    memberActor(accountId, doomed),
    doomed,
  );
  slowDelete.mock.restore();

  assert.equal(slowed, true);
  assert.equal(removed.ok, true, JSON.stringify(removed));
  assert.deepEqual(await survivingWorkspaces([doomed, kept].sort()), [kept]);
});

await test('the count reads this account and not the workspace table', async () => {
  // A second account holding a second workspace must not let the first account
  // delete its only one. The rule counts memberships of the caller.
  const accountId = randomUUID();
  const stranger = randomUUID();
  const mine = randomUUID();
  const theirs = randomUUID();
  await seedWorkspace(database, mine, [{ accountId, role: 'owner' }]);
  await seedWorkspace(database, theirs, [
    { accountId: stranger, role: 'owner' },
  ]);

  const refused = await deleteWorkspace(
    store,
    memberActor(accountId, mine),
    mine,
  );
  assert.equal(refused.ok, false);
  assert.equal(refused.ok ? '' : refused.error.code, 'forbidden');
  assert.deepEqual(
    await survivingWorkspaces([mine, theirs].sort()),
    [mine, theirs].sort(),
  );
});

await test('an owner deletes a workspace that holds a note with History', async () => {
  // A note has a document beside its revisions (record 0081), and a second
  // save gives it History. The delete removes every row of the workspace in
  // every table, so nothing of the note stays behind.
  const accountId = randomUUID();
  const doomed = randomUUID();
  const kept = randomUUID();
  await seedWorkspace(database, doomed, [{ accountId, role: 'owner' }]);
  await seedWorkspace(database, kept, [{ accountId, role: 'owner' }]);
  const actor = memberActor(accountId, doomed);
  const fileId = randomUUID();
  const first = revision({ fileId, path: 'notes/kept.md', text: '# One\n' });
  const second = revision({
    fileId,
    parents: [first.id],
    path: 'notes/kept.md',
    text: '# One\n\nTwo\n',
  });
  for (const [entry, head] of [
    [first, null],
    [second, first.id],
  ] as const) {
    const input = changeset(doomed, [entry], {
      expectedHeads: { [fileId]: head },
    });
    const saved = await content.transact(actor, doomed, (tx) =>
      acceptWithDocuments(
        content.documents,
        tx,
        actor,
        input,
        input.mutationId,
      ),
    );
    assert.equal(saved.ok, true, JSON.stringify(saved));
  }
  const before = await rowsLeftIn(doomed);
  assert.ok((before['note_documents'] ?? 0) > 0, JSON.stringify(before));
  assert.equal(before['revisions'], 2);

  const removed = await deleteWorkspace(store, actor, doomed);
  assert.equal(removed.ok, true, JSON.stringify(removed));
  // The request hides the workspace and leaves its rows to the erase job.
  const hidden = await rowsLeftIn(doomed);
  assert.equal(hidden['memberships'], undefined, JSON.stringify(hidden));
  assert.equal(hidden['revisions'], 2);
  const listed = await listWorkspaces(store, memberActor(accountId, kept));
  assert.deepEqual(
    listed.ok ? listed.value.workspaces.map((entry) => entry.workspaceId) : [],
    [kept],
  );

  await eraseQueued();
  assert.deepEqual(await rowsLeftIn(doomed), {});
  assert.deepEqual(await survivingWorkspaces([doomed, kept].sort()), [kept]);
});

await test('an erase that fails between batches goes on in the next run', async (t) => {
  const accountId = randomUUID();
  const doomed = randomUUID();
  const kept = randomUUID();
  await seedWorkspace(database, doomed, [{ accountId, role: 'owner' }]);
  await seedWorkspace(database, kept, [{ accountId, role: 'owner' }]);
  const removed = await deleteWorkspace(
    store,
    memberActor(accountId, doomed),
    doomed,
  );
  assert.equal(removed.ok, true, JSON.stringify(removed));

  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  const broken = t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = args[0];
      if (
        typeof sql === 'string' &&
        sql.includes('notesapp_erase_workspace_batch(')
      )
        args[0] = 'select 1/0 as done';
      return Reflect.apply(query, this, args);
    },
  );
  const failures: { errorClass: string; attempts: number }[] = [];
  await eraseQueued({
    failed: (errorClass, attempts) => failures.push({ errorClass, attempts }),
  });
  broken.mock.restore();

  assert.equal(failures.length, 1);
  assert.equal(failures[0]?.attempts, 1);
  assert.equal(JSON.stringify(failures).includes('division'), false);
  assert.deepEqual(
    await survivingWorkspaces([doomed, kept].sort()),
    [doomed, kept].sort(),
  );

  await eraseQueued();
  assert.deepEqual(await survivingWorkspaces([doomed, kept].sort()), [kept]);
  assert.deepEqual(await rowsLeftIn(doomed), {});
await test('the mark of a workspace is stored, listed and cleared under the runtime role', async () => {
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  const actor = memberActor(accountId, workspaceId);

  const listedIcon = async () => {
    const listed = await listWorkspaces(store, actor);
    assert.equal(listed.ok, true);
    return listed.ok
      ? listed.value.workspaces.find(
          (entry) => entry.workspaceId === workspaceId,
        )?.icon
      : undefined;
  };
  assert.equal(await listedIcon(), undefined);

  const stored = await updateWorkspaceIcon(store, actor, workspaceId, {
    text: 'RQ',
    color: 'violet',
  });
  assert.equal(stored.ok, true, JSON.stringify(stored));
  assert.deepEqual(await listedIcon(), { text: 'RQ', color: 'violet' });

  await updateWorkspaceIcon(store, actor, workspaceId, {
    text: null,
    color: null,
  });
  assert.equal(await listedIcon(), undefined);
});

await test('the database refuses a mark colour that is not a theme token', async () => {
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  const session = await openSession(database.migrationUrl);
  try {
    await assert.rejects(
      () =>
        session.query(
          "update workspaces set icon_color = 'red' where id = $1",
          [workspaceId],
        ),
      /workspaces_icon_color_check/,
    );
  } finally {
    await session.close();
  }
});

await content.close();
await store.close();
await database.destroy();
