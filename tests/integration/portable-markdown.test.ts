/** Portable path indexing, move rewrites, and legacy data migration. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  commitChangeset,
  listBacklinks,
  readFile,
  restoreFile,
} from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import {
  createDocumentService,
  migrateNoteDocuments,
  migratePortableMarkdown,
  openWorkspaceStore,
  runMigrations,
  testAuthPassword,
  testRuntimePassword,
} from '@tidynotebook/storage-server';
import {
  changeset,
  createDisposableDatabase,
  memberActor,
  openSession,
  revision,
  seedWorkspace,
  storeTextOfAnEarlierRelease,
} from './support/database.ts';

const database = await createDisposableDatabase();
const store = openWorkspaceStore(database.runtimeUrl, createDocumentService());

await test('a move rewrites inbound links in its accepted changeset', async () => {
  const workspaceId = randomUUID();
  const accountId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  const actor = memberActor(accountId, workspaceId);
  const target = revision({ fileId: randomUUID(), path: 'folder/a.md' });
  const source = revision({
    fileId: randomUUID(),
    path: 'folder/source.md',
    text: '[A](a.md)\n',
  });
  const changedSource = revision({
    fileId: randomUUID(),
    path: 'folder/changed.md',
    text: '# No link\n',
  });
  const seeded = changeset(workspaceId, [target, source, changedSource]);
  const first = await commitChangeset(store, actor, seeded, 'portable-seed');
  assert.equal(first.ok, true, JSON.stringify(first));

  const before = await listBacklinks(store, actor, workspaceId, target.fileId);
  assert.equal(before.ok, true);
  if (before.ok) assert.equal(before.value[0]?.fileId, source.fileId);

  const moved = revision({
    fileId: target.fileId,
    parents: [target.id],
    path: 'archive/a.md',
    text:
      target.content.kind === 'markdown' &&
      target.content.document.work.kind === 'text'
        ? target.content.document.work.text
        : '',
  });
  const changedWithLink = revision({
    fileId: changedSource.fileId,
    parents: [changedSource.id],
    path: changedSource.path,
    text: '[New link](a.md)\n',
  });
  const input = changeset(workspaceId, [moved, changedWithLink], {
    expectedHeads: {
      [target.fileId]: target.id,
      [changedSource.fileId]: changedSource.id,
    },
  });
  const accepted = await commitChangeset(store, actor, input, 'portable-move');
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  if (accepted.ok) assert.equal(accepted.value.revisionIds.length, 3);

  const linked = await readFile(store, actor, workspaceId, source.fileId);
  assert.equal(linked.ok, true);
  if (linked.ok)
    assert.equal(linked.value.head?.text, '[A](../archive/a.md)\n');
  const changed = await readFile(
    store,
    actor,
    workspaceId,
    changedSource.fileId,
  );
  assert.equal(changed.ok, true);
  if (changed.ok)
    assert.equal(changed.value.head?.text, '[New link](../archive/a.md)\n');
  const after = await listBacklinks(store, actor, workspaceId, target.fileId);
  assert.equal(after.ok, true);
  if (after.ok)
    assert.deepEqual(
      new Set(after.value.map((item) => item.fileId)),
      new Set([source.fileId, changedSource.fileId]),
    );
});

await test('the data migration rewrites live legacy links and reports dead links', async () => {
  const workspaceId = randomUUID();
  const accountId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  const actor = memberActor(accountId, workspaceId);
  const target = revision({ fileId: randomUUID(), path: 'plan.md' });
  const deadId = randomUUID();
  const source = revision({
    fileId: randomUUID(),
    path: 'folder/legacy.md',
    text: `[plan](/notes/${target.fileId}) [dead](/notes/${deadId})\n`,
  });
  const input = changeset(workspaceId, [target, source]);
  const seeded = await commitChangeset(store, actor, input, 'legacy-seed');
  assert.equal(seeded.ok, true, JSON.stringify(seeded));

  const result = await migratePortableMarkdown(
    database.migrationUrl,
    createDocumentService(),
  );
  assert.equal(result.revisedNotes, 1);
  assert.equal(result.deadReferences, 1);
  const migrated = await readFile(store, actor, workspaceId, source.fileId);
  assert.equal(migrated.ok, true);
  if (migrated.ok)
    assert.equal(
      migrated.value.head?.text,
      `[plan](../plan.md) [dead](/notes/${deadId})\n`,
    );
  const session = await openSession(database.migrationUrl);
  try {
    const rows = await session.query<{ reference: string }>(
      `select reference from portable_markdown_migration_report
       where workspace_id = $1`,
      [workspaceId],
    );
    assert.deepEqual(
      rows.map((row) => row.reference),
      [`/notes/${deadId}`],
    );
  } finally {
    await session.close();
  }
});

await test('the data migration starts the document of every note that has none', async () => {
  const workspaceId = randomUUID();
  const accountId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  const actor = memberActor(accountId, workspaceId);
  const live = revision({
    fileId: randomUUID(),
    path: 'live.md',
    text: '# Live\r\n\nText with é and 🙂.\n',
  });
  const trashed = revision({
    fileId: randomUUID(),
    path: 'trashed.md',
    text: '# Kept for Restore\n',
  });
  const seeded = await commitChangeset(
    store,
    actor,
    changeset(workspaceId, [live, trashed]),
    'documents-seed',
  );
  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  const tombstone = revision({
    fileId: trashed.fileId,
    parents: [trashed.id],
    path: trashed.path,
    deleted: true,
    text: '',
  });
  const removed = await commitChangeset(
    store,
    actor,
    changeset(workspaceId, [tombstone], {
      expectedHeads: { [trashed.fileId]: trashed.id },
    }),
    'documents-trash',
  );
  assert.equal(removed.ok, true, JSON.stringify(removed));

  // An earlier release wrote these notes, so neither holds a document.
  const session = await openSession(database.migrationUrl);
  try {
    await session.query('delete from note_documents where workspace_id = $1', [
      workspaceId,
    ]);
    const first = await migrateNoteDocuments(
      database.migrationUrl,
      createDocumentService(),
    );
    assert.equal(first.startedNotes, 2);
    const rows = await session.query<{
      file_id: string;
      epoch: number;
      bytes: Buffer;
    }>(
      `select file_id, epoch, bytes from note_documents
       where workspace_id = $1`,
      [workspaceId],
    );
    const texts = new Map(
      rows.map((row) => [
        row.file_id,
        readDocumentText(new Uint8Array(row.bytes)),
      ]),
    );
    // A live note starts from its head, with every line ending and every
    // character as stored. A note in Trash starts from the text that Restore
    // brings back, not from its empty tombstone (record 0084).
    assert.equal(texts.get(live.fileId), '# Live\r\n\nText with é and 🙂.\n');
    assert.equal(texts.get(trashed.fileId), '# Kept for Restore\n');
    assert.deepEqual(
      rows.map((row) => row.epoch),
      [1, 1],
    );
    // A second run finds every note started and writes nothing.
    const second = await migrateNoteDocuments(
      database.migrationUrl,
      createDocumentService(),
    );
    assert.equal(second.startedNotes, 0);
  } finally {
    await session.close();
  }
});

/**
 * The text after a link that the grammar refuses, by each limit that a
 * release added: HTML deeper than the nesting limit, and a paragraph of more
 * marks than one block may hold (record 0182).
 */
const refusedTails = [
  ['deep HTML', `${'<div>'.repeat(5000)}x\n`],
  ['too many marks', `${'!['.repeat(3000)}x${'](u)'.repeat(3000)}\n`],
] as const;

for (const [kind, tail] of refusedTails) {
  await test(`a move keeps a stored note that the grammar refuses and moves the rest (${kind})`, async () => {
    // Review of the audit of 2026-10-02. A limit of the grammar can be newer
    // than a stored note. The rewrite of an inbound link read that note and
    // threw the limit failure, so the move of another note was refused.
    const workspaceId = randomUUID();
    const accountId = randomUUID();
    await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
    const actor = memberActor(accountId, workspaceId);
    const target = revision({ fileId: randomUUID(), path: 'a.md' });
    const plain = revision({
      fileId: randomUUID(),
      path: 'plain.md',
      text: '[A](a.md)\n',
    });
    const refused = revision({
      fileId: randomUUID(),
      path: 'refused.md',
      text: '[A](a.md)\n\nOld text.\n',
    });
    const seeded = await commitChangeset(
      store,
      actor,
      changeset(workspaceId, [target, plain, refused]),
      `refused-seed-${kind}`,
    );
    assert.equal(seeded.ok, true, JSON.stringify(seeded));
    await storeTextOfAnEarlierRelease(
      database,
      workspaceId,
      refused.id,
      `[A](a.md)\n\n${tail}`,
    );

    const moved = revision({
      fileId: target.fileId,
      parents: [target.id],
      path: 'archive/a.md',
    });
    const accepted = await commitChangeset(
      store,
      actor,
      changeset(workspaceId, [moved], {
        expectedHeads: { [target.fileId]: target.id },
      }),
      `refused-move-${kind}`,
    );
    assert.equal(accepted.ok, true, JSON.stringify(accepted));
    if (accepted.ok) assert.equal(accepted.value.revisionIds.length, 2);
    const linked = await readFile(store, actor, workspaceId, plain.fileId);
    assert.equal(linked.ok, true);
    if (linked.ok) assert.equal(linked.value.head?.text, '[A](archive/a.md)\n');
    const kept = await readFile(store, actor, workspaceId, refused.fileId);
    assert.equal(kept.ok, true);
    if (kept.ok) assert.equal(kept.value.head?.revisionId, refused.id);
  });

  await test(`the data migration goes on past a note that the grammar refuses (${kind})`, async () => {
    // The migration of portable links reads every live note at each start,
    // before the server serves, so one refused note stopped the start.
    const workspaceId = randomUUID();
    const accountId = randomUUID();
    await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
    const actor = memberActor(accountId, workspaceId);
    const target = revision({ fileId: randomUUID(), path: 'plan.md' });
    // The run reads the notes by path, so the refused note comes first.
    const refused = revision({
      fileId: randomUUID(),
      path: 'a-refused.md',
      // Its own text, so it has a content row of its own.
      text: `[plan](/notes/${target.fileId}) and more\n`,
    });
    const legacy = revision({
      fileId: randomUUID(),
      path: 'b-legacy.md',
      text: `[plan](/notes/${target.fileId})\n`,
    });
    const seeded = await commitChangeset(
      store,
      actor,
      changeset(workspaceId, [target, refused, legacy]),
      `refused-legacy-seed-${kind}`,
    );
    assert.equal(seeded.ok, true, JSON.stringify(seeded));
    await storeTextOfAnEarlierRelease(
      database,
      workspaceId,
      refused.id,
      `[plan](/notes/${target.fileId})\n\n${tail}`,
    );

    await migratePortableMarkdown(
      database.migrationUrl,
      createDocumentService(),
    );
    const migrated = await readFile(store, actor, workspaceId, legacy.fileId);
    assert.equal(migrated.ok, true);
    if (migrated.ok)
      assert.equal(migrated.value.head?.text, '[plan](plan.md)\n');
    const kept = await readFile(store, actor, workspaceId, refused.fileId);
    assert.equal(kept.ok, true);
    if (kept.ok) assert.equal(kept.value.head?.revisionId, refused.id);
  });
}

await test('the migration keeps a restored note in its bounded snapshot scan', async (t) => {
  await using cleanup = new AsyncDisposableStack();
  const scanDatabase = await createDisposableDatabase();
  cleanup.defer(() => scanDatabase.destroy());
  const scanStore = openWorkspaceStore(
    scanDatabase.runtimeUrl,
    createDocumentService(),
  );
  cleanup.defer(() => scanStore.close());
  const workspaceId = randomUUID();
  const accountId = randomUUID();
  await seedWorkspace(scanDatabase, workspaceId, [
    { accountId, role: 'owner' },
  ]);
  const actor = memberActor(accountId, workspaceId);
  const id = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const notes = Array.from({ length: 18 }, (_, n) =>
    revision({
      fileId: id(n + 1),
      path: `note-${String(n + 1)}.md`,
      text:
        n === 0
          ? `[Last](/notes/${id(18)})\n`
          : n === 17
            ? `[First](/notes/${id(1)})\n`
            : '# Note\n',
    }),
  );
  const seeded = await commitChangeset(
    scanStore,
    actor,
    changeset(workspaceId, notes),
    'bounded-markdown-scan',
  );
  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  const source = notes.at(-1);
  assert.ok(source);
  const tombstone = revision({
    fileId: source.fileId,
    path: source.path,
    parents: [source.id],
    deleted: true,
    text: '',
  });
  const restoreId = randomUUID();
  const edited = revision({
    fileId: source.fileId,
    path: source.path,
    parents: [restoreId],
    text: `# Restored edit\n\n[First](/notes/${id(1)})\n`,
  });
  const remove = async () => {
    const result = await commitChangeset(
      scanStore,
      actor,
      changeset(workspaceId, [tombstone], {
        expectedHeads: { [source.fileId]: source.id },
      }),
      'scan-delete',
    );
    assert.equal(result.ok, true, JSON.stringify(result));
  };
  const restore = async () => {
    const restored = await restoreFile(
      scanStore,
      actor,
      {
        workspaceId,
        fileId: source.fileId,
        expectedHead: tombstone.id,
        revisionId: restoreId,
        ids: {
          mutationId: randomUUID(),
          deviceId: 'integration-test',
          clientTime: new Date().toISOString(),
        },
      },
      'scan-restore',
    );
    assert.equal(restored.ok, true, JSON.stringify(restored));
  };
  const edit = async () => {
    const result = await commitChangeset(
      scanStore,
      actor,
      changeset(workspaceId, [edited], {
        expectedHeads: { [source.fileId]: restoreId },
      }),
      'scan-edit',
    );
    assert.equal(result.ok, true, JSON.stringify(result));
  };
  const sql = await openSession(scanDatabase.migrationUrl);
  cleanup.defer(() => sql.close());
  await sql.query(`create function test_slow_markdown_scan() returns int language plpgsql as $$
    begin
      if current_setting('statement_timeout') <> '0' then
        raise exception 'Markdown scan has a statement deadline';
      end if;
      perform pg_sleep(1.1);
      return 1;
    end $$`);
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let pages = 0;
  let restoreBeforeLock = false;
  let restoredBeforeRead = false;
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const text = args[0];
      if (
        typeof text === 'string' &&
        text.includes('declare portable_markdown_candidates')
      )
        return Reflect.apply(query, this, [
          text.replace(
            'from files f',
            'from files f cross join test_slow_markdown_scan()',
          ),
          ...args.slice(1),
        ]);
      if (
        typeof text === 'string' &&
        text.includes('from portable_markdown_candidates') &&
        text.startsWith('fetch ')
      ) {
        pages += 1;
        if (pages === 2) {
          // The note is in Trash when PostgreSQL returns its candidate page.
          const next = args.at(-1);
          assert.ok(typeof next === 'function');
          void remove()
            .then(() => {
              restoreBeforeLock = true;
              Reflect.apply(query, this, args);
            })
            .catch((failure: unknown) =>
              Reflect.apply(next, undefined, [failure]),
            );
          return;
        }
      }
      if (
        restoreBeforeLock &&
        typeof text === 'string' &&
        text.includes('pg_advisory_xact_lock(hashtext($3::text)::bigint)')
      ) {
        // The old unlocked body read would miss the note. Restore it before
        // the lock is taken, so the locked read sees the new head.
        restoreBeforeLock = false;
        const next = args.at(-1);
        assert.ok(typeof next === 'function');
        void restore()
          .then(edit)
          .then(() => {
            restoredBeforeRead = true;
            Reflect.apply(query, this, args);
          })
          .catch((failure: unknown) =>
            Reflect.apply(next, undefined, [failure]),
          );
        return;
      }
      return Reflect.apply(query, this, args);
    },
  );
  const url = new URL(scanDatabase.migrationUrl);
  url.searchParams.set('query_timeout', '50');
  url.searchParams.set('options', '-c statement_timeout=100');
  await runMigrations({
    databaseUrl: url.href,
    documents: createDocumentService(),
    runtimePassword: testRuntimePassword,
    authPassword: testAuthPassword,
  });
  assert.ok(
    pages >= 3,
    `Expected multiple Markdown batches, observed ${String(pages)} queries.`,
  );
  assert.equal(restoredBeforeRead, true);
  const first = await readFile(scanStore, actor, workspaceId, id(1));
  const last = await readFile(scanStore, actor, workspaceId, id(18));
  assert.equal(first.ok && first.value.head?.text, '[Last](note-18.md)\n');
  assert.equal(
    last.ok && last.value.head?.text,
    '# Restored edit\n\n[First](note-1.md)\n',
  );
  assert.equal(last.ok && last.value.head?.parents[0], edited.id);
});

await test('a save can acquire the workspace lock during a slow migration batch', async (t) => {
  await using cleanup = new AsyncDisposableStack();
  const scanDatabase = await createDisposableDatabase();
  cleanup.defer(() => scanDatabase.destroy());
  const documents = createDocumentService();
  const scanStore = openWorkspaceStore(scanDatabase.runtimeUrl, documents);
  cleanup.defer(() => scanStore.close());
  const workspaceId = randomUUID();
  const accountId = randomUUID();
  await seedWorkspace(scanDatabase, workspaceId, [
    { accountId, role: 'owner' },
  ]);
  const actor = memberActor(accountId, workspaceId);
  const fileId = (index: number) =>
    `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  const target = revision({ fileId: fileId(17), path: 'target.md' });
  const text = `[Target](/notes/${target.fileId})\n`;
  const notes = Array.from({ length: 16 }, (_, index) =>
    revision({
      fileId: fileId(index + 1),
      path: `slow-${String(index + 1)}.md`,
      text,
    }),
  );
  const seeded = await commitChangeset(
    scanStore,
    actor,
    changeset(workspaceId, [...notes, target]),
    'slow-migration-seed',
  );
  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  const source = notes.at(-1);
  assert.ok(source);
  const edit = revision({
    fileId: source.fileId,
    path: source.path,
    parents: [source.id],
    text: `Live edit\n\n${text}`,
  });

  const converting = Promise.withResolvers<void>();
  let lookups = 0;
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = args[0];
      if (
        typeof sql === 'string' &&
        sql.includes("select 'note' as kind, f.id, f.path")
      ) {
        lookups += 1;
        converting.resolve();
        return Reflect.apply(query, this, [
          sql.replace('from files f', 'from files f cross join pg_sleep(0.4)'),
          ...args.slice(1),
        ]);
      }
      return Reflect.apply(query, this, args);
    },
  );

  const migration = migratePortableMarkdown(
    scanDatabase.migrationUrl,
    documents,
  );
  try {
    assert.equal(
      await Promise.race([
        converting.promise.then(() => true),
        migration.then(() => false),
      ]),
      true,
      'The migration did not start converting notes.',
    );
    const saved = await commitChangeset(
      scanStore,
      actor,
      changeset(workspaceId, [edit], {
        expectedHeads: { [source.fileId]: source.id },
      }),
      'save-during-migration',
    );
    assert.equal(saved.ok, true, JSON.stringify(saved));
    assert.ok(lookups < notes.length, 'The save finished after the batch.');
  } finally {
    await migration;
  }
  assert.equal((await migration).revisedNotes, notes.length);
  const last = await readFile(scanStore, actor, workspaceId, source.fileId);
  assert.equal(
    last.ok && last.value.head?.text,
    'Live edit\n\n[Target](target.md)\n',
  );
  assert.equal(last.ok && last.value.head?.parents[0], edit.id);
});

await test('reporting a thousand unresolved links allows a concurrent save', async (t) => {
  await using cleanup = new AsyncDisposableStack();
  const scanDatabase = await createDisposableDatabase();
  cleanup.defer(() => scanDatabase.destroy());
  const documents = createDocumentService();
  const scanStore = openWorkspaceStore(scanDatabase.runtimeUrl, documents);
  cleanup.defer(() => scanStore.close());
  const workspaceId = randomUUID();
  const accountId = randomUUID();
  await seedWorkspace(scanDatabase, workspaceId, [
    { accountId, role: 'owner' },
  ]);
  const actor = memberActor(accountId, workspaceId);
  const references = Array.from(
    { length: 1024 },
    (_, index) =>
      `/notes/00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  );
  const source = revision({
    fileId: randomUUID(),
    path: 'legacy-index.md',
    text: [...references, references[0]]
      .map((url) => `[Note](${url})`)
      .join('\n\n'),
  });
  const draft = revision({ fileId: randomUUID(), path: 'draft.md' });
  const seeded = await commitChangeset(
    scanStore,
    actor,
    changeset(workspaceId, [source, draft]),
    'report-seed',
  );
  assert.equal(seeded.ok, true, JSON.stringify(seeded));

  const reporting = Promise.withResolvers<void>();
  const saving = Promise.withResolvers<void>();
  let writes = 0;
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = args[0];
      if (
        typeof sql === 'string' &&
        sql.includes('insert into portable_markdown_migration_report')
      ) {
        writes += 1;
        reporting.resolve();
        const callback = args.at(-1);
        assert.ok(typeof callback === 'function');
        void saving.promise
          .then(() => delay(6))
          .then(() => {
            Reflect.apply(query, this, args);
          })
          .catch((error: unknown) =>
            Reflect.apply(callback, undefined, [error]),
          );
        return;
      }
      if (
        writes > 0 &&
        typeof sql === 'string' &&
        sql.includes('pg_advisory_xact_lock(hashtext($3::text)::bigint)')
      )
        saving.resolve();
      return Reflect.apply(query, this, args);
    },
  );

  const migration = migratePortableMarkdown(
    scanDatabase.migrationUrl,
    documents,
  );
  try {
    assert.equal(
      await Promise.race([
        reporting.promise.then(() => true),
        migration.then(() => false),
      ]),
      true,
    );
    const edit = revision({
      fileId: draft.fileId,
      path: draft.path,
      parents: [draft.id],
      text: 'Saved during reporting.\n',
    });
    const saved = await commitChangeset(
      scanStore,
      actor,
      changeset(workspaceId, [edit], {
        expectedHeads: { [draft.fileId]: draft.id },
      }),
      'save-during-reporting',
    );
    assert.equal(saved.ok, true, JSON.stringify(saved));
  } finally {
    saving.resolve();
    await migration;
  }

  assert.equal(writes, 1);
  assert.deepEqual(await migration, {
    revisedNotes: 0,
    deadReferences: references.length + 1,
  });
  const observer = await openSession(scanDatabase.migrationUrl);
  cleanup.defer(() => observer.close());
  const reported = await observer.query<{ reference: string }>(
    'select reference from portable_markdown_migration_report where workspace_id = $1 and source_path = $2 order by reference',
    [workspaceId, source.path],
  );
  assert.deepEqual(
    reported.map((row) => row.reference),
    references,
  );
  const savedDraft = await readFile(
    scanStore,
    actor,
    workspaceId,
    draft.fileId,
  );
  assert.equal(
    savedDraft.ok && savedDraft.value.head?.text,
    'Saved during reporting.\n',
  );
});

await store.close();
await database.destroy();
