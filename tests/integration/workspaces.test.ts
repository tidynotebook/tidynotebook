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
import { readFile } from 'node:fs/promises';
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
} from '@tidynotebook/core';
import {
  createDocumentService,
  openIdentityStore,
  openWorkspaceStore,
  type IdentityStoreHandle,
  type WorkspaceStoreHandle,
} from '@tidynotebook/storage-server';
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
      // The queue row waits for the object cleanup, which these tests do not run.
      `select table_name from information_schema.columns
        where table_schema = 'public' and column_name = 'workspace_id'
          and table_name <> 'workspace_erasures'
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

// The delete request runs under the changeset limit, so a slow request still
// hides the workspace. The erase job removes its rows later.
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
  const listed = await listWorkspaces(store, memberActor(accountId, kept));
  assert.deepEqual(
    listed.ok ? listed.value.workspaces.map((entry) => entry.workspaceId) : [],
    [kept],
  );
  await eraseQueued();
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
  // The request hides the workspace and leaves its rows, also its
  // membership, to the erase job.
  const hidden = await rowsLeftIn(doomed);
  assert.equal(hidden['memberships'], 1, JSON.stringify(hidden));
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

  const queued = await rowsLeftIn(doomed);
  const queuedRows = Object.values(queued).reduce((sum, n) => sum + n, 0);

  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let batches = 0;
  const broken = t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = args[0];
      if (
        typeof sql === 'string' &&
        sql.includes('notesapp_erase_workspace_batch(') &&
        ++batches === 2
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

  assert.equal(batches, 2);
  assert.equal(failures.length, 1);
  assert.equal(failures[0]?.attempts, 1);
  assert.equal(JSON.stringify(failures).includes('division'), false);
  // The first batch committed before the second one failed.
  const left = await rowsLeftIn(doomed);
  assert.equal(
    Object.values(left).reduce((sum, n) => sum + n, 0),
    queuedRows - 1,
    JSON.stringify({ queued, left }),
  );
  assert.deepEqual(
    await survivingWorkspaces([doomed, kept].sort()),
    [doomed, kept].sort(),
  );

  await eraseQueued();
  assert.deepEqual(await survivingWorkspaces([doomed, kept].sort()), [kept]);
  assert.deepEqual(await rowsLeftIn(doomed), {});
});

await test('the erase batches cover every table of a workspace and find each reference by an index', async () => {
  const session = await openSession(database.migrationUrl);
  try {
    const [source] = await session.query<{ body: string }>(
      `select pg_get_functiondef('public.notesapp_erase_workspace_step(uuid, integer)'::regprocedure) as body`,
    );
    const body = source?.body ?? '';
    // Every table that refers to the workspace, directly or through other
    // tables of it. The settings of a member go with its membership.
    const tables = await session.query<{ name: string }>(
      `with recursive held(relid) as (
          select 'public.workspaces'::regclass::oid
          union
          select c.conrelid from pg_constraint c join held on c.confrelid = held.relid
          where c.contype = 'f' and c.conrelid <> held.relid
        )
        select relid::regclass::text as name from held
        where relid <> 'public.workspaces'::regclass order by 1`,
    );
    const withMemberships = new Set([
      'daily_note_settings',
      'memberships',
      'template_settings',
    ]);
    const missing = tables
      .map((table) => table.name)
      .filter(
        (name) =>
          !withMemberships.has(name) &&
          !body.includes(`'${name}'`) &&
          !new RegExp(`\\bpublic\\.${name}\\b`).test(body),
      );
    assert.deepEqual(missing, []);

    // The steps run as the schema owner, which forced row security still
    // filters, so each such table needs an owner policy to read and delete.
    const hidden = await session.query<{ name: string }>(
      `select c.relname as name from pg_class c
        where c.oid::regclass::text = any ($1::text[]) and c.relforcerowsecurity
          and not (
            exists (select 1 from pg_policies p where p.schemaname = 'public'
              and p.tablename = c.relname and p.cmd in ('ALL', 'SELECT')
              and (current_user::name = any (p.roles) or 'public' = any (p.roles)))
            and exists (select 1 from pg_policies p where p.schemaname = 'public'
              and p.tablename = c.relname and p.cmd in ('ALL', 'DELETE')
              and (current_user::name = any (p.roles) or 'public' = any (p.roles))))
        order by 1`,
      [tables.map((table) => table.name)],
    );
    assert.deepEqual(
      hidden.map((row) => row.name),
      [],
    );

    const unindexed = await session.query<{ name: string }>(
      `select c.conname as name from pg_constraint c
        where c.contype = 'f'
          and c.confrelid::regclass::text = any ($1::text[])
          and not exists (
            select 1 from pg_index i
            where i.indrelid = c.conrelid
              and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey
              and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] <@ c.conkey)
        order by 1`,
      [[...tables.map((table) => table.name), 'workspaces']],
    );
    // The snapshot items go before the revisions, so the lookup of each
    // removed revision finds no row by the workspace index.
    assert.deepEqual(
      unindexed.map((row) => row.name),
      ['snapshot_items_revision_fk'],
    );
  } finally {
    await session.close();
  }
});

await test('a workspace with an assigned task and an open import is deleted and erased', async () => {
  const [ownerId = '', memberId = ''] = [randomUUID(), randomUUID()].sort();
  const doomed = randomUUID();
  const kept = randomUUID();
  const importId = randomUUID();
  await seedWorkspace(database, doomed, [
    { accountId: ownerId, role: 'owner' },
    { accountId: memberId, role: 'editor' },
  ]);
  await seedWorkspace(database, kept, [{ accountId: ownerId, role: 'owner' }]);
  const session = await openSession(database.migrationUrl);
  try {
    await session.query(
      `insert into tasks(workspace_id,id,title,occurrence_id,position,assignee_id,created_by,revision,field_revisions)
        values ($1,gen_random_uuid(),'Assigned',gen_random_uuid(),'a',$2,$3,1,'{}')`,
      [doomed, memberId, ownerId],
    );
    await session.query(
      `insert into archive_import_uploads (workspace_id, account_id, import_id, session_id)
        values ($1, $2, $3, 'session-1')`,
      [doomed, ownerId, importId],
    );
    // A live workspace still refuses to drop an assignee before its tasks.
    await session.query('begin');
    await session.query(
      'delete from memberships where workspace_id = $1 and account_id = $2',
      [doomed, memberId],
    );
    await assert.rejects(
      () => session.query('commit'),
      /tasks_assignee_membership_fk/,
    );

    const removed = await deleteWorkspace(
      store,
      memberActor(ownerId, doomed),
      doomed,
    );
    assert.equal(removed.ok, true, JSON.stringify(removed));
    // The member keeps its row until the erase, but its access ends now.
    const [keptRows] = await session.query<{ total: number }>(
      'select count(*)::int as total from memberships where workspace_id = $1',
      [doomed],
    );
    assert.equal(keptRows?.total, 2);
    const memberView = await listWorkspaces(
      store,
      memberActor(memberId, doomed),
    );
    assert.equal(
      memberView.ok &&
        memberView.value.workspaces.some(
          (entry) => entry.workspaceId === doomed,
        ),
      false,
    );
    await eraseQueued();
    assert.deepEqual(await survivingWorkspaces([doomed, kept].sort()), [kept]);

    const key = `staging/imports/${ownerId}/${doomed}/${importId}.zip`;
    const queued = await session.query<{ action: string }>(
      'select action from archive_import_deletes where object_key = $1 order by action',
      [key],
    );
    assert.deepEqual(
      queued.map((row) => row.action),
      ['object', 'session'],
    );
    // The queue row waits for the import cleanup, so the age signal sees it.
    const [queue] = await session.query<{
      next: string | null;
      queued: number;
    }>(
      'select next_workspace_id as next, queued from notesapp_workspace_erasure_queue()',
    );
    assert.equal(queue?.next, null);
    assert.ok((queue?.queued ?? 0) >= 1);
    // Drain the import cleanup through its own finish call, which can add a
    // marker row after a session row, and the workspace multipart scan.
    for (let round = 0; round < 5; round += 1) {
      const pending = await session.query<{ key: string; action: string }>(
        'select object_key as key, action from archive_import_deletes where workspace_id = $1',
        [doomed],
      );
      if (pending.length === 0) break;
      for (const row of pending)
        await session.query(
          'select notesapp_finish_archive_import_delete($1, $2)',
          [row.key, row.action],
        );
    }
    await session.query(
      'delete from archive_multipart_scans where scope = $1',
      [doomed],
    );
    await session.query('select * from notesapp_workspace_erasure_queue()');
    const [after] = await session.query<{ left: number }>(
      'select count(*)::int as left from workspace_erasures where workspace_id = $1',
      [doomed],
    );
    assert.equal(after?.left, 0);
  } finally {
    await session.close();
  }
});

await test('one erase batch of open imports finishes under the standard limit', async () => {
  const accountId = randomUUID();
  const doomed = randomUUID();
  const kept = randomUUID();
  await seedWorkspace(database, doomed, [{ accountId, role: 'owner' }]);
  await seedWorkspace(database, kept, [{ accountId, role: 'owner' }]);
  const session = await openSession(database.migrationUrl);
  try {
    await session.query(
      `insert into archive_import_uploads (workspace_id, account_id, import_id, session_id)
        select $1, $2, gen_random_uuid(), 'session-' || n from generate_series(1, $3) n`,
      // The delete request stops the first 16 imports itself.
      [doomed, accountId, defaultWorkspaceErasureOptions.batchRows + 16],
    );
  } finally {
    await session.close();
  }
  const removed = await deleteWorkspace(
    store,
    memberActor(accountId, doomed),
    doomed,
  );
  assert.equal(removed.ok, true, JSON.stringify(removed));
  // The store runs the batch under the standard 850 ms statement limit.
  assert.equal(
    await store.eraseWorkspaceBatch(
      doomed,
      defaultWorkspaceErasureOptions.batchRows,
    ),
    false,
  );
  await eraseQueued();
  assert.deepEqual(await survivingWorkspaces([doomed, kept].sort()), [kept]);
});

await test('a workspace that waits for its erase is not the other workspace of a member', async () => {
  const [ownerId = '', memberId = ''] = [randomUUID(), randomUUID()].sort();
  const doomed = randomUUID();
  const shared = randomUUID();
  await seedWorkspace(database, doomed, [
    { accountId: ownerId, role: 'owner' },
    { accountId: memberId, role: 'editor' },
  ]);
  await seedWorkspace(database, shared, [
    { accountId: ownerId, role: 'owner' },
    { accountId: memberId, role: 'editor' },
  ]);
  const removed = await deleteWorkspace(
    store,
    memberActor(ownerId, doomed),
    doomed,
  );
  assert.equal(removed.ok, true, JSON.stringify(removed));

  assert.equal(
    await store.collaboration(memberActor(memberId, shared), shared, (tx) =>
      tx.changeMember(memberId, null, true),
    ),
    'last_workspace',
  );
  assert.equal(
    await store.collaboration(memberActor(ownerId, shared), shared, (tx) =>
      tx.changeMember(memberId, null, false),
    ),
    'ok',
  );
  const session = await openSession(database.migrationUrl);
  try {
    const live = await session.query<{ name: string; role: string }>(
      `select w.name, m.role::text as role from memberships m
        join workspaces w on w.id = m.workspace_id
        where m.account_id = $1 and w.deleting_at is null`,
      [memberId],
    );
    assert.deepEqual(live, [{ name: 'Personal', role: 'owner' }]);
  } finally {
    await session.close();
  }
  await eraseQueued();
});

await test('the erase batches remove import results in bounded batches', async () => {
  const accountId = randomUUID();
  const doomed = randomUUID();
  const kept = randomUUID();
  await seedWorkspace(database, doomed, [{ accountId, role: 'owner' }]);
  await seedWorkspace(database, kept, [{ accountId, role: 'owner' }]);
  const runtime = await openSession(database.runtimeUrl, accountId);
  try {
    await runtime.query(
      `insert into archive_import_results
        (workspace_id, account_id, import_id, notes, attachments, skipped_files, skipped_kinds)
        select $1, $2, gen_random_uuid(), 1, 0, 0, '{}' from generate_series(1, 3)`,
      [doomed, accountId],
    );
  } finally {
    await runtime.close();
  }
  const removed = await deleteWorkspace(
    store,
    memberActor(accountId, doomed),
    doomed,
  );
  assert.equal(removed.ok, true, JSON.stringify(removed));
  const session = await openSession(database.migrationUrl);
  try {
    const resultsLeft = async (): Promise<number | undefined> =>
      (
        await session.query<{ total: number }>(
          'select count(*)::int as total from archive_import_results where workspace_id = $1',
          [doomed],
        )
      )[0]?.total;
    // The batches before it remove the other rows of the workspace first.
    for (let round = 0; round < 50 && (await resultsLeft()) === 3; round += 1)
      assert.equal(await store.eraseWorkspaceBatch(doomed, 2), false);
    assert.equal(await resultsLeft(), 1);
    assert.deepEqual(await survivingWorkspaces([doomed]), [doomed]);
  } finally {
    await session.close();
  }
  await eraseQueued();
  assert.deepEqual(await survivingWorkspaces([doomed, kept].sort()), [kept]);
});

await test('one import stop call does either the open uploads or the pending sessions', async () => {
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  const pendingKey = `staging/imports/${accountId}/${workspaceId}/${randomUUID()}.zip`;
  const session = await openSession(database.migrationUrl);
  try {
    await session.query(
      `insert into archive_import_uploads (workspace_id, account_id, import_id, session_id)
        values ($1, $2, gen_random_uuid(), 'session-open')`,
      [workspaceId, accountId],
    );
    await session.query(
      `insert into archive_import_deletes (workspace_id, account_id, object_key, action, session_id, due_at)
        values ($1, $2, $3, 'session', 'session-pending', clock_timestamp() + interval '1 hour')`,
      [workspaceId, accountId, pendingKey],
    );
    const stop = async (): Promise<number | undefined> =>
      (
        await session.query<{ removed: number }>(
          'select notesapp_stop_workspace_imports($1, 10) as removed',
          [workspaceId],
        )
      )[0]?.removed;
    const pendingObjects = async (): Promise<number | undefined> =>
      (
        await session.query<{ total: number }>(
          `select count(*)::int as total from archive_import_deletes
            where object_key = $1 and action = 'object'`,
          [pendingKey],
        )
      )[0]?.total;
    assert.equal(await stop(), 1);
    assert.equal(await pendingObjects(), 0);
    assert.equal(await stop(), 1);
    assert.equal(await pendingObjects(), 1);
    assert.equal(await stop(), 0);
  } finally {
    await session.close();
  }
});

await test('an erase batch finds the open imports among many closed ones by an index', async () => {
  const accountId = randomUUID();
  const doomed = randomUUID();
  const kept = randomUUID();
  await seedWorkspace(database, doomed, [{ accountId, role: 'owner' }]);
  await seedWorkspace(database, kept, [{ accountId, role: 'owner' }]);
  const session = await openSession(database.migrationUrl);
  try {
    // More open uploads than the delete request stops, so the batch reads
    // the rest through the loop.
    await session.query(
      `insert into archive_import_uploads (workspace_id, account_id, import_id, session_id, closed)
        select $1, $2, gen_random_uuid(), 'session-' || n, n > 100
        from generate_series(1, 100000) n`,
      [doomed, accountId],
    );
    // The account has open uploads in other workspaces too, so the index of
    // open uploads by account is not selective for this workspace.
    await session.query(
      `insert into archive_import_uploads (workspace_id, account_id, import_id, session_id)
        select $1, $2, gen_random_uuid(), 'other-' || n from generate_series(1, 20000) n`,
      [kept, accountId],
    );
    await session.query('analyze archive_import_uploads');
    // The query of the open-upload loop in notesapp_stop_workspace_imports.
    const plan = await session.query<{ 'QUERY PLAN': string }>(
      `explain select u.account_id, u.import_id, u.session_id, u.generation
        from public.archive_import_uploads u
        where u.workspace_id = $1 and not u.closed
        order by u.account_id, u.import_id limit $2`,
      [doomed, defaultWorkspaceErasureOptions.batchRows],
    );
    assert.match(
      plan.map((row) => row['QUERY PLAN']).join('\n'),
      /Index Scan using archive_import_uploads_workspace_open/,
    );
    const removed = await deleteWorkspace(
      store,
      memberActor(accountId, doomed),
      doomed,
    );
    assert.equal(removed.ok, true, JSON.stringify(removed));
    // The store runs the batch under the standard 850 ms statement limit.
    assert.equal(
      await store.eraseWorkspaceBatch(
        doomed,
        defaultWorkspaceErasureOptions.batchRows,
      ),
      false,
    );
    const [open] = await session.query<{ total: number }>(
      'select count(*)::int as total from archive_import_uploads where workspace_id = $1 and not closed',
      [doomed],
    );
    assert.equal(open?.total, 0);
    for (let round = 0; round < 100; round += 1)
      if (await store.eraseWorkspaceBatch(doomed, 5000)) break;
    assert.deepEqual(await survivingWorkspaces([doomed, kept].sort()), [kept]);
  } finally {
    await session.query(
      'delete from archive_import_uploads where workspace_id = $1',
      [kept],
    );
    await session.close();
  }
});

await test('migration 0078 refuses an index of its name with another definition', async () => {
  const source = await readFile(
    new URL(
      '../../packages/storage-server/migrations/0078_archive_open_uploads.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const check = source
    .split('--> statement-breakpoint')
    .find((statement) => statement.includes('DO $$'));
  assert.ok(check);
  const session = await openSession(database.migrationUrl);
  const rebuild = (where: string) =>
    session.query(
      `drop index archive_import_uploads_workspace_open;
       create index archive_import_uploads_workspace_open
         on public.archive_import_uploads (workspace_id, account_id, import_id) where ${where}`,
    );
  try {
    await session.query(check);
    await rebuild('closed');
    await assert.rejects(() => session.query(check), /another definition/);
  } finally {
    await rebuild('not closed');
    await session.close();
  }
  const verify = await openSession(database.migrationUrl);
  try {
    await verify.query(check);
  } finally {
    await verify.close();
  }
});

await test('a workspace delete records each member removal against its owner', async () => {
  // The owner sorts first, so a delete of one row at a time removes it before the member.
  const [ownerId = '', memberId = ''] = [randomUUID(), randomUUID()].sort();
  const doomed = randomUUID();
  const kept = randomUUID();
  await seedWorkspace(database, doomed, [
    { accountId: ownerId, role: 'owner' },
    { accountId: memberId, role: 'editor' },
  ]);
  await seedWorkspace(database, kept, [{ accountId: ownerId, role: 'owner' }]);
  const removed = await deleteWorkspace(
    store,
    memberActor(ownerId, doomed),
    doomed,
  );
  assert.equal(removed.ok, true, JSON.stringify(removed));
  // The memberships go in the last erase batch, after the tasks.
  await eraseQueued();

  const session = await openSession(database.migrationUrl);
  try {
    const events = await session.query<{ owner: string | null }>(
      `select owner_account_id as owner from account_events
        where workspace_id = $1 and member_account_id = $2
          and kind = 'workspace_member_removed'`,
      [doomed, memberId],
    );
    assert.deepEqual(
      events.map((event) => event.owner),
      [ownerId],
    );
  } finally {
    await session.close();
  }
});

await test('an erase batch restores the purge setting of its caller', async () => {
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

  const session = await openSession(database.migrationUrl);
  try {
    const seen = new Set<boolean>();
    for (let step = 0; step < 1000 && !seen.has(true); step += 1) {
      await session.query('begin');
      await session.query(
        "select set_config('notesapp.purge', 'marker', true)",
      );
      const [batch] = await session.query<{ done: boolean }>(
        'select notesapp_erase_workspace_batch($1, 1) as done',
        [doomed],
      );
      const [setting] = await session.query<{ purge: string }>(
        "select current_setting('notesapp.purge') as purge",
      );
      await session.query('commit');
      assert.equal(setting?.purge, 'marker');
      seen.add(batch?.done === true);
    }
    assert.deepEqual([seen.has(false), seen.has(true)], [true, true]);
  } finally {
    await session.close();
  }
  assert.deepEqual(await survivingWorkspaces([doomed, kept].sort()), [kept]);
});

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
