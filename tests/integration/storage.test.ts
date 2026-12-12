/**
 * Workspace storage against a real PostgreSQL service.
 *
 * Every check below runs with the runtime role, which cannot migrate and
 * cannot bypass row security. Start the service first:
 *
 * ```sh
 * sudo -n docker compose -f compose.test.yaml up -d --wait
 * ```
 */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { inspect } from 'node:util';
import type { AcceptedChangeset, Result } from '@tidynotebook/core';
import { acceptWithDocuments, isOperationalError } from '@tidynotebook/core';
import {
  createDocumentService,
  createTestDatabase,
  dropTestDatabase,
  migrationsFolder,
  openWorkspaceStore,
  runMigrations,
  runtimeRole,
  withCredentials,
  withDatabaseName,
  WorkspaceUnavailableError,
  writeChargeBytes,
  type WorkspaceStoreHandle,
} from '@tidynotebook/storage-server';
import {
  changeset,
  createDisposableDatabase,
  markdown,
  markdownDigest,
  memberActor,
  openSession,
  revision,
  seedWorkspace,
  testServerUrl,
  testActor,
  type TestDatabase,
} from './support/database.ts';

const database: TestDatabase = await createDisposableDatabase();
const store: WorkspaceStoreHandle = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  {
    poolSize: 6,
  },
);

/** Creates one workspace with one owner and returns its identifiers. */
async function newWorkspace(
  limitBytes?: bigint,
): Promise<{ workspaceId: string; accountId: string }> {
  const workspaceId = randomUUID();
  const accountId = randomUUID();
  await seedWorkspace(
    database,
    workspaceId,
    [{ accountId, role: 'owner' }],
    limitBytes,
  );
  return { workspaceId, accountId };
}

/** Fails the test when a changeset was not accepted. */
function accepted(result: Result<AcceptedChangeset>): AcceptedChangeset {
  if (!result.ok) {
    assert.fail(`the changeset was rejected with ${result.error.code}`);
  }
  return result.value;
}

/** The value that a failing call threw, or a clear test failure. */
async function thrownBy(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  assert.fail('the call was expected to fail');
}

/** Counts rows of one table inside one workspace. */
async function countRows(table: string, workspaceId: string): Promise<number> {
  const session = await openSession(database.migrationUrl);
  try {
    const rows = await session.query<{ total: number }>(
      `select count(*)::int as total from ${table} where workspace_id = $1`,
      [workspaceId],
    );
    return rows[0]?.total ?? -1;
  } finally {
    await session.close();
  }
}

await test('accepted changesets: writes a two file changeset and reports both heads', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const first = revision({ fileId: randomUUID(), path: 'notes/one.md' });
  const second = revision({ fileId: randomUUID(), path: 'notes/two.md' });
  const input = changeset(workspaceId, [first, second]);

  const outcome = accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        input,
        'digest-two-files',
      ),
    ),
  );

  assert.equal(outcome.mutationId, input.mutationId);
  assert.deepEqual(
    [...outcome.revisionIds].sort(),
    [first.id, second.id].sort(),
  );
  assert.equal(outcome.cursor, '1');

  const heads = await store.transact(actor, workspaceId, (tx) =>
    tx.heads([first.fileId, second.fileId]),
  );
  assert.equal(heads.get(first.fileId), first.id);
  assert.equal(heads.get(second.fileId), second.id);
  assert.equal(await countRows('revisions', workspaceId), 2);
  assert.equal(await countRows('sync_changes', workspaceId), 2);
});

await test('accepted changesets: stores equal content once inside one workspace', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const shared = markdown('# shared body\n');
  const input = changeset(workspaceId, [
    revision({
      fileId: randomUUID(),
      path: 'notes/copy-a.md',
      content: shared,
    }),
    revision({
      fileId: randomUUID(),
      path: 'notes/copy-b.md',
      content: shared,
    }),
  ]);

  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        input,
        'digest-duplicate',
      ),
    ),
  );

  assert.equal(await countRows('contents', workspaceId), 1);
  assert.equal(await countRows('revisions', workspaceId), 2);
});

await test('accepted changesets: records the accepted path of every live file', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const only = revision({ fileId: randomUUID(), path: 'notes/live.md' });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [only]),
        'digest-live',
      ),
    ),
  );
  assert.equal(await countRows('live_paths', workspaceId), 1);

  const removal = revision({
    fileId: only.fileId,
    parents: [only.id],
    path: 'notes/live.md',
    deleted: true,
    text: '# notes/live.md\n',
  });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [removal]),
        'digest-removed',
      ),
    ),
  );
  assert.equal(await countRows('live_paths', workspaceId), 0);
});

await test('accepted changesets: rejects a second live file on one accepted path', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [
          revision({ fileId: randomUUID(), path: 'notes/taken.md' }),
        ]),
        'digest-taken',
      ),
    ),
  );

  const clash = revision({ fileId: randomUUID(), path: 'notes/taken.md' });
  const result = await store.transact(actor, workspaceId, (tx) =>
    acceptWithDocuments(
      store.documents,
      tx,
      actor,
      changeset(workspaceId, [clash]),
      'digest-clash',
    ),
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'path_conflict');
    assert.deepEqual(result.error.fileIds, [clash.fileId]);
  }
  assert.equal(await countRows('live_paths', workspaceId), 1);
});

await test('accepted changesets: swaps two accepted paths inside one changeset', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const left = revision({ fileId: randomUUID(), path: 'notes/left.md' });
  const right = revision({ fileId: randomUUID(), path: 'notes/right.md' });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [left, right]),
        'digest-before-swap',
      ),
    ),
  );

  const swap = changeset(workspaceId, [
    revision({
      fileId: left.fileId,
      parents: [left.id],
      path: 'notes/right.md',
      text: '# left moved\n',
    }),
    revision({
      fileId: right.fileId,
      parents: [right.id],
      path: 'notes/left.md',
      text: '# right moved\n',
    }),
  ]);
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(store.documents, tx, actor, swap, 'digest-swap'),
    ),
  );

  const session = await openSession(database.migrationUrl);
  try {
    const rows = await session.query<{ file_id: string; path: string }>(
      'select file_id, path from live_paths where workspace_id = $1 order by path',
      [workspaceId],
    );
    assert.deepEqual(
      rows.map((row) => row.path),
      ['notes/left.md', 'notes/right.md'],
    );
    assert.equal(rows[0]?.file_id, right.fileId);
    assert.equal(rows[1]?.file_id, left.fileId);
  } finally {
    await session.close();
  }
});

await test('a path conflict rolls back every write and leaves the transaction usable', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const leftText = 'Left seed.\n';
  const rightText = 'Right seed.\n';
  const left = revision({
    fileId: randomUUID(),
    path: 'notes/left.md',
    text: leftText,
  });
  const right = revision({
    fileId: randomUUID(),
    path: 'notes/right.md',
    text: rightText,
  });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [left, right]),
        'seed-before-conflict',
      ),
    ),
  );
  const leftMovedText = 'Left moved. [Plan](Plan.md)\n';
  const rightMovedText = 'Right moved.\n';
  const leftMoved = revision({
    fileId: left.fileId,
    path: right.path,
    parents: [left.id],
    text: leftMovedText,
  });
  const rightMoved = revision({
    fileId: right.fileId,
    path: left.path,
    parents: [right.id],
    text: rightMovedText,
  });
  const rejectedText = 'Rejected text. [Ghost](Ghost.md)\n';
  const conflict = changeset(workspaceId, [
    revision({
      fileId: left.fileId,
      path: left.path,
      parents: [leftMoved.id],
      text: rejectedText,
    }),
  ]);
  const finalText = 'Final text. [Kept](Kept.md)\n';
  const final = revision({
    fileId: left.fileId,
    path: right.path,
    parents: [leftMoved.id],
    text: finalText,
  });
  const outcome = await store.transact(actor, workspaceId, async (tx) => {
    const swapped = accepted(
      await acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [leftMoved, rightMoved]),
        'swap-before-conflict',
      ),
    );
    assert.equal(swapped.cursor, '2');
    const before = {
      heads: await tx.headStates([left.fileId, right.fileId]),
      documents: await tx.documents([left.fileId, right.fileId]),
      feed: await tx.syncChanges('0', 100),
      search: await tx.search('moved', 10),
      links: await tx.backlinks('notes/Plan.md', 10),
    };
    const refusal = await acceptWithDocuments(
      store.documents,
      tx,
      actor,
      conflict,
      'conflict-that-must-roll-back',
    );
    assert.equal(refusal.ok, false);
    if (!refusal.ok) assert.equal(refusal.error.code, 'path_conflict');
    assert.deepEqual(
      await tx.headStates([left.fileId, right.fileId]),
      before.heads,
    );
    assert.deepEqual(
      await tx.documents([left.fileId, right.fileId]),
      before.documents,
    );
    assert.deepEqual(await tx.syncChanges('0', 100), before.feed);
    assert.deepEqual(await tx.search('moved', 10), before.search);
    assert.deepEqual(await tx.backlinks('notes/Plan.md', 10), before.links);
    assert.deepEqual(await tx.search('rejected', 10), []);
    assert.deepEqual(await tx.backlinks('notes/Ghost.md', 10), []);
    assert.equal(await tx.receipt(conflict.mutationId, accountId), null);
    const saved = accepted(
      await acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [final]),
        'valid-save-after-conflict',
      ),
    );
    assert.equal(saved.cursor, '3');
    return saved;
  });
  assert.equal(outcome.revisions[0]?.path, right.path);
  for (const [table, total] of [
    ['files', 2],
    ['live_paths', 2],
    ['contents', 5],
    ['revisions', 5],
    ['revision_parents', 3],
    ['changesets', 3],
    ['mutation_receipts', 3],
    ['sync_changes', 5],
    ['note_documents', 2],
    ['search_index', 2],
    ['note_links', 1],
  ] as const)
    assert.equal(await countRows(table, workspaceId), total, table);
  const owner = await openSession(database.migrationUrl);
  try {
    const missing = await owner.query<{ total: number }>(
      'select count(*)::int as total from contents where workspace_id = $1 and digest = $2',
      [workspaceId, markdownDigest(rejectedText)],
    );
    assert.equal(missing[0]?.total, 0);
    const usage = await owner.query<{ bytes_used: string; text_bytes: string }>(
      'select bytes_used::text, text_bytes::text from workspace_usage where workspace_id = $1',
      [workspaceId],
    );
    const contentBytes = [
      leftText,
      rightText,
      leftMovedText,
      rightMovedText,
      finalText,
    ].reduce(
      (total, text) => total + BigInt(Buffer.byteLength(text, 'utf8')),
      0n,
    );
    const charge = writeChargeBytes(contentBytes, 5, 3).toString();
    assert.deepEqual(usage, [{ bytes_used: charge, text_bytes: charge }]);
  } finally {
    await owner.close();
  }
  const stored = await store.transact(actor, workspaceId, (tx) =>
    tx.revision(final.id),
  );
  assert.equal(stored?.text, finalText);
  assert.ok(stored?.document !== null && stored?.document !== undefined);
  assert.equal(store.documents.readText(stored.document), finalText);
});

await test('workspace boundaries: rejects a parent revision of another workspace', async () => {
  const source = await newWorkspace();
  const target = await newWorkspace();
  const sourceActor = memberActor(source.accountId, source.workspaceId);
  const seed = revision({ fileId: randomUUID(), path: 'notes/source.md' });
  accepted(
    await store.transact(sourceActor, source.workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        sourceActor,
        changeset(source.workspaceId, [seed]),
        'digest-source',
      ),
    ),
  );

  const targetActor = memberActor(target.accountId, target.workspaceId);
  const borrowed = revision({
    fileId: randomUUID(),
    parents: [seed.id],
    path: 'notes/borrowed.md',
  });
  const result = await store.transact(targetActor, target.workspaceId, (tx) =>
    acceptWithDocuments(
      store.documents,
      tx,
      targetActor,
      changeset(target.workspaceId, [borrowed]),
      'digest-borrowed',
    ),
  );

  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'invalid_graph');
  assert.equal(await countRows('revisions', target.workspaceId), 0);
});

await test('workspace boundaries: rejects a cross workspace revision through the composite foreign key', async () => {
  const source = await newWorkspace();
  const target = await newWorkspace();
  const actor = memberActor(source.accountId, source.workspaceId);
  const seed = revision({ fileId: randomUUID(), path: 'notes/fk.md' });
  accepted(
    await store.transact(actor, source.workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(source.workspaceId, [seed]),
        'digest-fk',
      ),
    ),
  );

  const session = await openSession(database.migrationUrl);
  try {
    const failure = await session.failure(
      `insert into revision_parents (workspace_id, child_id, parent_id, ordinal)
       values ($1, $2, $3, 0)`,
      [target.workspaceId, randomUUID(), seed.id],
    );
    assert.equal(failure.code, '23503');
    assert.match(failure.message, /revision_parents_(child|parent)_fk/);
  } finally {
    await session.close();
  }
});

await test('workspace boundaries: leaves no partial result when one file of a changeset fails', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const good = revision({ fileId: randomUUID(), path: 'notes/good.md' });
  const bad = revision({
    fileId: randomUUID(),
    parents: [randomUUID()],
    path: 'notes/bad.md',
  });

  const result = await store.transact(actor, workspaceId, (tx) =>
    acceptWithDocuments(
      store.documents,
      tx,
      actor,
      changeset(workspaceId, [good, bad]),
      'digest-partial',
    ),
  );

  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'invalid_graph');
  assert.equal(await countRows('revisions', workspaceId), 0);
  assert.equal(await countRows('contents', workspaceId), 0);
  assert.equal(await countRows('changesets', workspaceId), 0);
  assert.equal(await countRows('live_paths', workspaceId), 0);
  const heads = await store.transact(actor, workspaceId, (tx) =>
    tx.heads([good.fileId, bad.fileId]),
  );
  assert.equal(heads.get(good.fileId), null);
  assert.equal(heads.get(bad.fileId), null);
});

await test('commit order: allocates strictly increasing cursors without a gap', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const inputs = Array.from({ length: 4 }, (_, index) =>
    changeset(workspaceId, [
      revision({ fileId: randomUUID(), path: `notes/parallel-${index}.md` }),
    ]),
  );

  const outcomes = await Promise.all(
    inputs.map((input, index) =>
      store.transact(actor, workspaceId, (tx) =>
        acceptWithDocuments(
          store.documents,
          tx,
          actor,
          input,
          `digest-parallel-${index}`,
        ),
      ),
    ),
  );

  const cursors = outcomes
    .map((outcome) => Number(accepted(outcome).cursor))
    .sort((left, right) => left - right);
  assert.deepEqual(cursors, [1, 2, 3, 4]);

  const session = await openSession(database.migrationUrl);
  try {
    const rows = await session.query<{ cursor: string }>(
      'select cursor from changesets where workspace_id = $1 order by cursor',
      [workspaceId],
    );
    assert.deepEqual(
      rows.map((row) => Number(row.cursor)),
      [1, 2, 3, 4],
    );
    const last = await session.query<{ last_cursor: string }>(
      'select last_cursor from workspace_cursors where workspace_id = $1',
      [workspaceId],
    );
    assert.equal(Number(last[0]?.last_cursor), 4);
  } finally {
    await session.close();
  }
});

await test('immutable rows: rejects an update or a delete on a stored revision', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const first = revision({ fileId: randomUUID(), path: 'notes/immutable.md' });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [first]),
        'digest-immutable',
      ),
    ),
  );
  // A second revision gives `revision_parents` a row to protect.
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [
          revision({
            fileId: first.fileId,
            parents: [first.id],
            path: 'notes/immutable.md',
            text: '# second body\n',
          }),
        ]),
        'digest-immutable-2',
      ),
    ),
  );

  const owner = await openSession(database.migrationUrl);
  try {
    for (const table of [
      'revisions',
      'revision_parents',
      'contents',
      'changesets',
      'mutation_receipts',
    ]) {
      const updated = await owner.failure(
        `update ${table} set workspace_id = workspace_id where workspace_id = $1`,
        [workspaceId],
      );
      assert.equal(updated.code, '23001');
      const deleted = await owner.failure(
        `delete from ${table} where workspace_id = $1`,
        [workspaceId],
      );
      assert.equal(deleted.code, '23001');
    }
  } finally {
    await owner.close();
  }

  const runtime = await openSession(database.runtimeUrl, accountId);
  try {
    const denied = await runtime.failure(
      'update revisions set message = $2 where workspace_id = $1',
      [workspaceId, 'changed'],
    );
    assert.equal(denied.code, '42501');
  } finally {
    await runtime.close();
  }
});

await test('pooled identity: keeps no identity on a released connection', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const single = openWorkspaceStore(
    database.runtimeUrl,
    createDocumentService(),
    { poolSize: 1 },
  );
  try {
    const only = revision({ fileId: randomUUID(), path: 'notes/pooled.md' });
    accepted(
      await single.transact(actor, workspaceId, (tx) =>
        acceptWithDocuments(
          store.documents,
          tx,
          actor,
          changeset(workspaceId, [only]),
          'digest-pooled',
        ),
      ),
    );

    assert.equal(await single.readPooledIdentity(), null);

    const abandoned = revision({
      fileId: randomUUID(),
      path: 'notes/abandoned.md',
    });
    const stopped = new Error('stop the callback after its write');
    await assert.rejects(
      () =>
        single.transact(actor, workspaceId, async (tx) => {
          accepted(
            await acceptWithDocuments(
              single.documents,
              tx,
              actor,
              changeset(workspaceId, [abandoned]),
              'digest-abandoned',
            ),
          );
          throw stopped;
        }),
      (error: unknown) => error === stopped,
    );
    assert.equal(await single.readPooledIdentity(), null);
    assert.equal(await countRows('revisions', workspaceId), 1);

    // The same connection now serves a stranger. A leaked identity would make
    // the workspace visible to it.
    const stranger = testActor(randomUUID(), [
      { workspaceId, actions: ['read', 'write'] },
    ]);
    await assert.rejects(
      () => single.transact(stranger, workspaceId, (tx) => tx.role(accountId)),
      WorkspaceUnavailableError,
    );
    assert.equal(await single.readPooledIdentity(), null);
  } finally {
    await single.close();
  }
});

await test('read-only and repeatable-read transactions keep their database modes', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const first = revision({ fileId: randomUUID(), path: 'notes/modes.md' });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [first]),
        'modes-first',
      ),
    ),
  );
  const next = revision({
    fileId: first.fileId,
    path: first.path,
    parents: [first.id],
    text: 'Next text.\n',
  });
  await store.transact(
    actor,
    workspaceId,
    async (tx) => {
      assert.equal(
        (await tx.headStates([first.fileId])).get(first.fileId)?.revisionId,
        first.id,
      );
      accepted(
        await store.transact(actor, workspaceId, (writer) =>
          acceptWithDocuments(
            store.documents,
            writer,
            actor,
            changeset(workspaceId, [next]),
            'modes-next',
          ),
        ),
      );
      assert.equal(
        (await tx.headStates([first.fileId])).get(first.fileId)?.revisionId,
        first.id,
      );
    },
    { readOnly: true, isolation: 'repeatable-read' },
  );
  assert.equal(
    (
      await store.transact(
        actor,
        workspaceId,
        (tx) => tx.headStates([first.fileId]),
        { readOnly: true },
      )
    ).get(first.fileId)?.revisionId,
    next.id,
  );

  const latest = revision({
    fileId: first.fileId,
    path: first.path,
    parents: [next.id],
    text: 'Latest text.\n',
  });
  await store.transact(
    actor,
    workspaceId,
    async (tx) => {
      assert.equal(
        (await tx.headStates([first.fileId])).get(first.fileId)?.revisionId,
        next.id,
      );
      accepted(
        await store.transact(actor, workspaceId, (writer) =>
          acceptWithDocuments(
            store.documents,
            writer,
            actor,
            changeset(workspaceId, [latest]),
            'modes-latest',
          ),
        ),
      );
      assert.equal(
        (await tx.headStates([first.fileId])).get(first.fileId)?.revisionId,
        latest.id,
      );
    },
    { readOnly: true },
  );
  const forbidden = revision({
    fileId: randomUUID(),
    path: 'notes/forbidden.md',
  });
  await assert.rejects(
    () =>
      store.transact(
        actor,
        workspaceId,
        (tx) =>
          acceptWithDocuments(
            store.documents,
            tx,
            actor,
            changeset(workspaceId, [forbidden]),
            'read-only-write',
          ),
        { readOnly: true },
      ),
    isOperationalError,
  );
  assert.equal(await countRows('files', workspaceId), 1);
  assert.equal(await countRows('revisions', workspaceId), 3);
});

await test('a Save waits for the workspace lock and reads the committed head after it', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const first = revision({ fileId: randomUUID(), path: 'notes/ordered.md' });
  const second = revision({
    fileId: first.fileId,
    path: first.path,
    parents: [first.id],
    text: 'Second Save.\n',
  });
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const holderUrl = new URL(database.runtimeUrl);
  const waiterUrl = new URL(database.runtimeUrl);
  const holderName = `save-holder-${randomUUID()}`;
  const waiterName = `save-waiter-${randomUUID()}`;
  holderUrl.searchParams.set('application_name', holderName);
  waiterUrl.searchParams.set('application_name', waiterName);
  const holder = openWorkspaceStore(
    holderUrl.toString(),
    createDocumentService(),
    { poolSize: 1 },
  );
  const waiter = openWorkspaceStore(
    waiterUrl.toString(),
    createDocumentService(),
    { poolSize: 1 },
  );
  const observer = await openSession(database.migrationUrl);
  let entered = false;
  let waiting: Promise<AcceptedChangeset> | undefined;
  const holding = holder.transact(actor, workspaceId, async (tx) => {
    const value = accepted(
      await acceptWithDocuments(
        holder.documents,
        tx,
        actor,
        changeset(workspaceId, [first]),
        'ordered-first',
      ),
    );
    held.resolve();
    await release.promise;
    return value;
  });
  try {
    await Promise.race([held.promise, holding]);
    waiting = waiter.transact(actor, workspaceId, async (tx) => {
      entered = true;
      assert.equal(
        (await tx.headStates([first.fileId])).get(first.fileId)?.revisionId,
        first.id,
      );
      return accepted(
        await acceptWithDocuments(
          waiter.documents,
          tx,
          actor,
          changeset(workspaceId, [second]),
          'ordered-second',
        ),
      );
    });
    const deadline = Date.now() + 10000;
    for (;;) {
      const blocked = await observer.query<{ waiting: boolean }>(
        `select exists (
           select 1 from pg_stat_activity holder, pg_stat_activity waiter
           where holder.application_name = $1 and waiter.application_name = $2
             and holder.pid = any(pg_blocking_pids(waiter.pid))
         ) as waiting`,
        [holderName, waiterName],
      );
      if (blocked[0]?.waiting === true) break;
      assert.equal(entered, false, 'a Save passed a held workspace lock');
      assert.ok(
        Date.now() < deadline,
        'a Save did not wait on the workspace lock',
      );
      await setImmediate();
    }
    assert.equal(entered, false);
    release.resolve();
    assert.equal((await holding).cursor, '1');
    assert.equal((await waiting).cursor, '2');
    const feed = await waiter.transact(
      actor,
      workspaceId,
      (tx) => tx.syncChanges('0', 10),
      { readOnly: true },
    );
    assert.deepEqual(
      feed.changes.map((change) => {
        assert.ok(change.kind === 'update' || change.kind === 'document');
        return change.revisionId;
      }),
      [first.id, second.id],
    );
  } finally {
    release.resolve();
    await Promise.allSettled([
      holding,
      ...(waiting === undefined ? [] : [waiting]),
    ]);
    await observer.close();
    await holder.close();
    await waiter.close();
  }
});

await test('a full pool refuses rather than waits without bound', async () => {
  // The defect this covers: the pool was built with no connection timeout, so
  // the driver waited without bound both for a free slot and for the
  // connection itself. A request behind a full pool held its slot until the
  // whole request bound fired, and every request behind it waited as well.
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const tight = openWorkspaceStore(
    database.runtimeUrl,
    createDocumentService(),
    {
      poolSize: 1,
      connectionTimeoutMs: 250,
    },
  );
  let release = (): void => {};
  const held = new Promise<void>((accept) => {
    release = accept;
  });
  try {
    // One transaction holds the only connection of this pool.
    const holding = tight.transact(actor, workspaceId, async (tx) => {
      await tx.role(accountId);
      await held;
      return null;
    });
    // A second caller finds no connection. It is refused inside the bound and
    // does not wait for the transaction above.
    const startedAt = Date.now();
    await assert.rejects(
      () => tight.transact(actor, workspaceId, (tx) => tx.role(accountId)),
      (error: unknown) =>
        isOperationalError(error) && error.kind === 'unavailable',
    );
    assert.ok(
      Date.now() - startedAt < 4000,
      'the refusal took longer than the bound',
    );
    release();
    await holding;
  } finally {
    release();
    await tight.close();
  }
});

await test('quota: rejects new content and keeps the earlier state', async () => {
  const quota = (1n << 20n) + 2000n;
  const { workspaceId, accountId } = await newWorkspace(quota);
  const actor = memberActor(accountId, workspaceId);
  const first = revision({ fileId: randomUUID(), path: 'notes/q1.md' });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [first]),
        'digest-q1',
      ),
    ),
  );

  const second = revision({ fileId: randomUUID(), path: 'notes/q2.md' });
  const rejected = await store.transact(actor, workspaceId, (tx) =>
    acceptWithDocuments(
      store.documents,
      tx,
      actor,
      changeset(workspaceId, [second]),
      'digest-q2',
    ),
  );
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.equal(rejected.error.code, 'quota');

  const heads = await store.transact(actor, workspaceId, (tx) =>
    tx.heads([first.fileId, second.fileId]),
  );
  assert.equal(heads.get(first.fileId), first.id);
  assert.equal(heads.get(second.fileId), null);
  assert.equal(await countRows('revisions', workspaceId), 1);
  assert.equal(await countRows('contents', workspaceId), 1);
});

await test('quota: accepts a control operation on a full workspace', async () => {
  const quota = (1n << 20n) + 2000n;
  const { workspaceId, accountId } = await newWorkspace(quota);
  const actor = memberActor(accountId, workspaceId);
  const body = markdown('# control\n');
  const first = revision({
    fileId: randomUUID(),
    path: 'notes/control.md',
    content: body,
  });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [first]),
        'digest-control-1',
      ),
    ),
  );
  const blocked = await store.transact(actor, workspaceId, (tx) =>
    acceptWithDocuments(
      store.documents,
      tx,
      actor,
      changeset(workspaceId, [
        revision({ fileId: randomUUID(), path: 'notes/blocked.md' }),
      ]),
      'digest-control-blocked',
    ),
  );
  assert.equal(blocked.ok, false);

  // The deletion reuses stored content, so it adds no new bytes and the
  // reserved control capacity keeps it acceptable.
  const removal = revision({
    fileId: first.fileId,
    parents: [first.id],
    path: 'notes/control.md',
    deleted: true,
    content: body,
  });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [removal]),
        'digest-control-delete',
      ),
    ),
  );
  assert.equal(await countRows('live_paths', workspaceId), 0);
});

/** The migrations the repository holds, as the Drizzle journal lists them. */
async function reviewedMigrationCount(): Promise<number> {
  const journal: unknown = JSON.parse(
    await readFile(join(migrationsFolder(), 'meta', '_journal.json'), 'utf8'),
  );
  assert.ok(
    typeof journal === 'object' && journal !== null && 'entries' in journal,
    'the migration journal is a record with entries',
  );
  const entries: unknown = journal.entries;
  assert.ok(Array.isArray(entries), 'the migration journal lists its entries');
  return entries.length;
}

await test('migrations: applies to an empty database and is a no operation the second time', async () => {
  const fresh = await createDisposableDatabase();
  try {
    const session = await openSession(fresh.migrationUrl);
    try {
      const tables = await session.query<{ total: number }>(
        `select count(*)::int as total from information_schema.tables
         where table_schema = 'public'`,
      );
      assert.ok((tables[0]?.total ?? 0) >= 21);
      const before = await session.query<{ total: number }>(
        'select count(*)::int as total from drizzle.__drizzle_migrations',
      );
      // Every reviewed migration is recorded exactly once. The count comes
      // from the journal, so this catches a journal that no longer agrees
      // with the applied set without naming a number that ages.
      assert.equal(
        before[0]?.total,
        await reviewedMigrationCount(),
        'every reviewed migration must be recorded exactly once',
      );
      const version = await session.query<{ version: number }>(
        'select public.notesapp_schema_version() as version',
      );
      assert.equal(version[0]?.version, before[0]?.total);

      await runMigrations({
        documents: createDocumentService(),
        databaseUrl: fresh.migrationUrl,
        runtimePassword: 'notesapp_app_test_password',
        authPassword: 'notesapp_auth_test_password',
      });

      const applied = await session.query<{ total: number }>(
        'select count(*)::int as total from drizzle.__drizzle_migrations',
      );
      assert.equal(applied[0]?.total, before[0]?.total);
    } finally {
      await session.close();
    }
  } finally {
    await fresh.destroy();
  }
});

await test('migrations: two concurrent runs serialize on one session lock', async () => {
  const serverUrl = testServerUrl();
  const name = `notesapp_test_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const migrationUrl = await createTestDatabase(serverUrl, name);
  const run = {
    databaseUrl: migrationUrl,
    runtimePassword: 'notesapp_app_test_password',
    authPassword: 'notesapp_auth_test_password',
    documents: createDocumentService(),
  };
  try {
    await Promise.all([runMigrations(run), runMigrations(run)]);
    const session = await openSession(migrationUrl);
    try {
      const applied = await session.query<{ total: number }>(
        'select count(*)::int as total from drizzle.__drizzle_migrations',
      );
      assert.equal(applied[0]?.total, await reviewedMigrationCount());
    } finally {
      await session.close();
    }
  } finally {
    await dropTestDatabase(serverUrl, name);
  }
});

await test('content digests: the stored digest is the digest of the text', async () => {
  // A save carries work and the workspace derives the text, so no client can
  // state a digest that names other bytes (record 0081). The stored content
  // is addressed by the digest of exactly the text it holds.
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const text = '# the accepted body\n';
  const written = revision({
    fileId: randomUUID(),
    path: 'notes/derived.md',
    content: markdown(text),
  });

  const result = await store.transact(actor, workspaceId, (tx) =>
    acceptWithDocuments(
      store.documents,
      tx,
      actor,
      changeset(workspaceId, [written]),
      'digest-derived',
    ),
  );

  assert.equal(result.ok, true, JSON.stringify(result));
  const reader = await openSession(database.migrationUrl);
  try {
    const rows = await reader.query<{ digest: string; markdown: string }>(
      'select digest, markdown from contents where workspace_id = $1',
      [workspaceId],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.markdown, text);
    assert.equal(rows[0]?.digest, markdownDigest(text));
  } finally {
    await reader.close();
  }
});

await test('content digests: an attachment must carry its object digest', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const objectId = randomUUID();
  const owner = await openSession(database.migrationUrl);
  try {
    await owner.query(
      `insert into attachment_objects (workspace_id, id, digest, size, media_type, state)
       values ($1, $2, 'sha256-object-digest', 24, 'image/png', 'finalized')`,
      [workspaceId, objectId],
    );
  } finally {
    await owner.close();
  }

  const wrong = revision({
    fileId: randomUUID(),
    path: 'attachments/one.png',
    content: { kind: 'attachment', digest: 'sha256-other', objectId },
  });
  const rejected = await store.transact(actor, workspaceId, (tx) =>
    acceptWithDocuments(
      store.documents,
      tx,
      actor,
      changeset(workspaceId, [wrong]),
      'digest-attachment-wrong',
    ),
  );
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.equal(rejected.error.code, 'invalid_content');

  const right = revision({
    fileId: randomUUID(),
    path: 'attachments/two.png',
    content: {
      kind: 'attachment',
      digest: 'sha256-object-digest',
      objectId,
    },
  });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [right]),
        'digest-attachment-ok',
      ),
    ),
  );
});

await test('workspace boundaries: content cannot name an object of another workspace', async () => {
  const source = await newWorkspace();
  const target = await newWorkspace();
  const objectId = randomUUID();
  const owner = await openSession(database.migrationUrl);
  try {
    await owner.query(
      `insert into attachment_objects (workspace_id, id, digest, size, media_type, state)
       values ($1, $2, 'sha256-foreign', 24, 'image/png', 'finalized')`,
      [source.workspaceId, objectId],
    );
    const failure = await owner.failure(
      `insert into contents (workspace_id, digest, kind, size, object_id)
       values ($1, 'sha256-foreign', 'attachment', 24, $2)`,
      [target.workspaceId, objectId],
    );
    assert.equal(failure.code, '23503');
    assert.match(failure.message, /contents_object_fk/);
  } finally {
    await owner.close();
  }
});

await test('quota: a reused digest still needs room below the control reserve', async () => {
  const quota = (1n << 20n) + 2000n;
  const { workspaceId, accountId } = await newWorkspace(quota);
  const actor = memberActor(accountId, workspaceId);
  const body = markdown('# reuse\n');
  const first = revision({
    fileId: randomUUID(),
    path: 'notes/reuse-a.md',
    content: body,
  });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [first]),
        'digest-reuse-1',
      ),
    ),
  );

  // The second file adds no content bytes, but its revision and its receipt
  // are still retained data, so it must fit below the reserve line.
  const second = revision({
    fileId: randomUUID(),
    path: 'notes/reuse-b.md',
    content: body,
  });
  const rejected = await store.transact(actor, workspaceId, (tx) =>
    acceptWithDocuments(
      store.documents,
      tx,
      actor,
      changeset(workspaceId, [second]),
      'digest-reuse-2',
    ),
  );
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.equal(rejected.error.code, 'quota');
  assert.equal(await countRows('revisions', workspaceId), 1);

  // A changeset that deletes every file it touches may use the reserve.
  const removal = revision({
    fileId: first.fileId,
    parents: [first.id],
    path: 'notes/reuse-a.md',
    deleted: true,
    content: body,
  });
  accepted(
    await store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [removal]),
        'digest-reuse-delete',
      ),
    ),
  );
  assert.equal(await countRows('live_paths', workspaceId), 0);
});

await test('unavailable workspace: a non member gets a dedicated error', async () => {
  const { workspaceId } = await newWorkspace();
  const stranger = testActor(randomUUID(), [
    { workspaceId, actions: ['read', 'write'] },
  ]);
  const error = await thrownBy(() =>
    store.transact(stranger, workspaceId, (tx) => tx.role(stranger.accountId)),
  );
  assert.ok(error instanceof WorkspaceUnavailableError);
  assert.equal(isOperationalError(error), false);
});

await test('operational failures: a refused connection stays an infrastructure failure', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const secret = 'wrong-password-marker';
  const broken = openWorkspaceStore(
    withCredentials(database.runtimeUrl, runtimeRole, secret),
    createDocumentService(),
    { poolSize: 1 },
  );
  try {
    const error = await thrownBy(() =>
      broken.transact(actor, workspaceId, () => Promise.resolve(null)),
    );
    assert.ok(isOperationalError(error));
    assert.equal(error.kind, 'unavailable');
    assert.equal(inspect(error, { depth: 10 }).includes(secret), false);
  } finally {
    await broken.close();
  }
});

await test('operational failures: the reported cause carries no stored content', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  const marker = 'TIDYNOTEBOOK-CONTENT-MARKER-4f19';
  // A null byte is valid in a JavaScript string and invalid in a PostgreSQL
  // text value, so the content insert fails with the note body still bound to
  // the statement.
  const body = markdown(`# ${marker}\u0000`);
  const only = revision({
    fileId: randomUUID(),
    path: `notes/${marker}.md`,
    content: body,
  });

  const error = await thrownBy(() =>
    store.transact(actor, workspaceId, (tx) =>
      acceptWithDocuments(
        store.documents,
        tx,
        actor,
        changeset(workspaceId, [only]),
        'digest-marker',
      ),
    ),
  );

  assert.ok(isOperationalError(error));
  const printed = inspect(error, { depth: 10 });
  assert.equal(printed.includes(marker), false);
  assert.equal(printed.includes(marker), false);
});

await test('operational failures: an unreachable server is unavailable', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  // Port 1 refuses the connection, so the driver reports ECONNREFUSED rather
  // than a SQLSTATE.
  const dead = openWorkspaceStore(
    'postgres://notesapp_app:unused@127.0.0.1:1/notesapp_test',
    createDocumentService(),
    { poolSize: 1 },
  );
  try {
    const error = await thrownBy(() =>
      dead.transact(actor, workspaceId, () => Promise.resolve(null)),
    );
    assert.ok(isOperationalError(error));
    assert.equal(error.kind, 'unavailable');
  } finally {
    await dead.close();
  }

  const missing = openWorkspaceStore(
    withDatabaseName(database.runtimeUrl, 'notesapp_test_absent_database'),
    createDocumentService(),
    { poolSize: 1 },
  );
  try {
    const error = await thrownBy(() =>
      missing.transact(actor, workspaceId, () => Promise.resolve(null)),
    );
    assert.ok(isOperationalError(error));
    assert.equal(error.kind, 'unavailable');
  } finally {
    await missing.close();
  }
});

await test('callback failures: a value that is not a database failure travels unchanged', async () => {
  const { workspaceId, accountId } = await newWorkspace();
  const actor = memberActor(accountId, workspaceId);
  class UseCaseStop extends Error {}
  const error = await thrownBy(() =>
    store.transact(actor, workspaceId, () =>
      Promise.reject(new UseCaseStop('the use case stopped')),
    ),
  );
  assert.ok(error instanceof UseCaseStop);
  assert.equal(isOperationalError(error), false);
});

await test('acceptance time: server_time uses clock_timestamp', async () => {
  const session = await openSession(database.migrationUrl);
  try {
    const rows = await session.query<{
      table_name: string;
      column_default: string;
    }>(
      `select table_name, column_default from information_schema.columns
       where table_schema = 'public' and column_name = 'server_time'
       order by table_name`,
    );
    assert.deepEqual(
      rows.map((row) => row.table_name),
      ['changesets', 'revisions'],
    );
    for (const row of rows) {
      assert.match(row.column_default, /clock_timestamp\(\)/);
    }
  } finally {
    await session.close();
  }
});

await store.close();
await database.destroy();
