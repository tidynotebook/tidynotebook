/**
 * The controls of an account in the database (records 0189 and 0190).
 *
 * Each refusal here is proved with the use case bypassed: a statement of the
 * runtime role calls the function that the store calls, so the database holds
 * the rule however the layers above it fail.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import {
  acceptWithDocuments,
  commitChangeset,
  defaultAccountLimitBytes,
  registerAccount,
} from '@tidynotebook/core';
import {
  createDocumentService,
  createTestDatabase,
  dropTestDatabase,
  isLockedRefusal,
  openAttachmentStore,
  openFileObjectStore,
  migrationsFolder,
  openIdentityStore,
  openWorkspaceStore,
  runMigrations,
  testAuthPassword,
  testRuntimePassword,
  type IdentityStoreHandle,
  type WorkspaceStoreHandle,
} from '@tidynotebook/storage-server';
import {
  changeset,
  createDisposableDatabase,
  markdown,
  memberActor,
  openSession,
  revision,
  seedWorkspace,
  testServerUrl,
  type TestDatabase,
  type TestSession,
} from './support/database.ts';

const database: TestDatabase = await createDisposableDatabase();
const identity: IdentityStoreHandle = openIdentityStore(database.runtimeUrl, {
  poolSize: 4,
});
const content: WorkspaceStoreHandle = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  { poolSize: 4 },
);

/** A runtime session of the operator: the setting on and no account. */
async function operatorSession(): Promise<TestSession> {
  const session = await openSession(database.runtimeUrl);
  await session.query("select set_config('notesapp.operator', 'on', false)");
  return session;
}

/** One account that owns one workspace, made by the provisioning path. */
async function owner(): Promise<{ accountId: string; workspaceId: string }> {
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await seedWorkspace(database, workspaceId, [{ accountId, role: 'owner' }]);
  return { accountId, workspaceId };
}

type ControlsRow = {
  standing: string;
  removal_at: Date | null;
  limit_bytes: string;
  text_limit_bytes: string | null;
  published_transfer_limit_bytes: string | null;
  download_limit_bytes: string | null;
  teams: boolean;
  collaboration: boolean;
  controls_revision: string;
  removal_notices: number;
};

/** The stored controls of one account, read with the migration role. */
async function storedControls(accountId: string): Promise<ControlsRow> {
  const session = await openSession(database.migrationUrl);
  try {
    const rows = await session.query<ControlsRow>(
      `select standing::text as standing, removal_at,
              limit_bytes::text as limit_bytes,
              text_limit_bytes::text as text_limit_bytes,
              published_transfer_limit_bytes::text
                as published_transfer_limit_bytes,
              download_limit_bytes::text as download_limit_bytes,
              teams, collaboration,
              controls_revision::text as controls_revision, removal_notices
         from accounts where id = $1`,
      [accountId],
    );
    const row = rows[0];
    assert.ok(row !== undefined, 'the account has no row');
    return row;
  } finally {
    await session.close();
  }
}

/** One write of every control, as the operator, with a revision. */
async function writeControls(
  accountId: string,
  revision: number,
  change: {
    readonly standing?: 'active' | 'locked';
    readonly removalAt?: string | null;
    readonly limitBytes?: bigint;
    readonly textLimitBytes?: bigint | null;
  },
): Promise<string> {
  const session = await operatorSession();
  try {
    const rows = await session.query<{ outcome: string }>(
      `select notesapp_set_account_controls($1, $2, $3::account_standing,
         $4::timestamptz, $5::bigint, $6::bigint, null, null, true, true)
         as outcome`,
      [
        accountId,
        revision,
        change.standing ?? 'active',
        change.removalAt ?? null,
        (change.limitBytes ?? defaultAccountLimitBytes).toString(),
        change.textLimitBytes === undefined || change.textLimitBytes === null
          ? null
          : change.textLimitBytes.toString(),
      ],
    );
    return rows[0]?.outcome ?? '';
  } finally {
    await session.close();
  }
}

await test('an installation that sets nothing keeps every account active with no new limit', async () => {
  const made = await owner();
  const controls = await storedControls(made.accountId);
  assert.equal(controls.standing, 'active');
  assert.equal(controls.removal_at, null);
  assert.equal(controls.text_limit_bytes, null);
  assert.equal(controls.published_transfer_limit_bytes, null);
  assert.equal(controls.download_limit_bytes, null);
  assert.equal(controls.teams, true);
  assert.equal(controls.collaboration, true);
  assert.equal(controls.controls_revision, '1');
});

await test('the database refuses every write of a locked account', async () => {
  const made = await owner();
  assert.equal(
    await writeControls(made.accountId, 1, { standing: 'locked' }),
    'written',
  );
  // The use case bypassed: the function that every commit calls refuses.
  const session = await openSession(database.runtimeUrl, made.accountId);
  try {
    const failure = await session.failure(
      'select notesapp_add_usage($1, 1::bigint, 0::bigint)',
      [made.workspaceId],
    );
    assert.equal(failure.code, 'NA004');
    // A deletion adds no content and is refused too.
    const empty = await session.failure(
      'select notesapp_add_usage($1, 0::bigint, 0::bigint)',
      [made.workspaceId],
    );
    assert.equal(empty.code, 'NA004');
  } finally {
    await session.close();
  }
  // The use case answers the same refusal, and writes nothing.
  const actor = memberActor(made.accountId, made.workspaceId);
  const fileId = randomUUID();
  const refused = await content.transact(actor, made.workspaceId, (tx) =>
    acceptWithDocuments(
      content.documents,
      tx,
      actor,
      changeset(made.workspaceId, [
        revision({ fileId, path: 'locked.md', content: markdown('# Locked') }),
      ]),
      `locked-${made.workspaceId}`,
    ),
  );
  assert.deepEqual(refused, {
    ok: false,
    error: { code: 'account_locked', fileIds: [fileId] },
  });
  // Active again, the same write goes through.
  assert.equal(
    await writeControls(made.accountId, 2, { standing: 'active' }),
    'written',
  );
  const accepted = await content.transact(actor, made.workspaceId, (tx) =>
    acceptWithDocuments(
      content.documents,
      tx,
      actor,
      changeset(made.workspaceId, [
        revision({ fileId, path: 'locked.md', content: markdown('# Locked') }),
      ]),
      `unlocked-${made.workspaceId}`,
    ),
  );
  assert.ok(accepted.ok);
});

await test('a control write with an old revision changes nothing', async () => {
  const made = await owner();
  assert.equal(
    await writeControls(made.accountId, 1, {
      standing: 'locked',
      removalAt: '2030-01-01T00:00:00Z',
    }),
    'written',
  );
  const before = await storedControls(made.accountId);
  assert.equal(before.controls_revision, '2');
  // A retried write that read revision 1 arrives after the change.
  assert.equal(
    await writeControls(made.accountId, 1, { standing: 'active' }),
    'changed',
  );
  assert.deepEqual(await storedControls(made.accountId), before);
  assert.equal(await writeControls(randomUUID(), 1, {}), 'missing');
});

await test('only a locked account holds a removal time, and a new time resets its notices', async () => {
  const made = await owner();
  const session = await operatorSession();
  try {
    const failure = await session.failure(
      `select notesapp_set_account_controls($1, 1, 'active', now(),
         $2::bigint, null, null, null, true, true)`,
      [made.accountId, defaultAccountLimitBytes.toString()],
    );
    assert.equal(failure.code, '23514');
  } finally {
    await session.close();
  }
  assert.equal(
    await writeControls(made.accountId, 1, {
      standing: 'locked',
      removalAt: '2030-01-01T00:00:00Z',
    }),
    'written',
  );
  const setup = await openSession(database.migrationUrl);
  try {
    await setup.query('update accounts set removal_notices = 2 where id = $1', [
      made.accountId,
    ]);
  } finally {
    await setup.close();
  }
  assert.equal(
    await writeControls(made.accountId, 2, {
      standing: 'locked',
      removalAt: '2030-02-01T00:00:00Z',
    }),
    'written',
  );
  assert.equal((await storedControls(made.accountId)).removal_notices, 0);
});

await test('only an administrator or the operator writes the controls', async () => {
  const made = await owner();
  const session = await openSession(database.runtimeUrl, made.accountId);
  try {
    const failure = await session.failure(
      `select notesapp_set_account_controls($1, 1, 'active', null,
         $2::bigint, null, null, null, true, true)`,
      [made.accountId, '1'],
    );
    assert.equal(failure.code, '42501');
    // The runtime role holds no update right on the row either.
    const direct = await session.failure(
      "update accounts set standing = 'active' where id = $1",
      [made.accountId],
    );
    assert.equal(direct.code, '42501');
  } finally {
    await session.close();
  }
});

await test('the database refuses text past the text limit and an image past the storage limit', async () => {
  const made = await owner();
  assert.equal(
    await writeControls(made.accountId, 1, {
      limitBytes: 100_000n,
      textLimitBytes: 10_000n,
    }),
    'written',
  );
  const session = await openSession(database.runtimeUrl, made.accountId);
  try {
    await session.query(
      'select notesapp_add_usage($1, 9000::bigint, 0::bigint)',
      [made.workspaceId],
    );
    const text = await session.failure(
      'select notesapp_add_usage($1, 1001::bigint, 0::bigint)',
      [made.workspaceId],
    );
    assert.equal(text.code, 'NA003');
    // An image counts toward the storage limit alone, so it still fits.
    await session.query(
      'select notesapp_add_usage($1, 0::bigint, 50000::bigint)',
      [made.workspaceId],
    );
    const image = await session.failure(
      'select notesapp_add_usage($1, 0::bigint, 41001::bigint)',
      [made.workspaceId],
    );
    assert.equal(image.code, 'NA003');
    const usage = await session.query<{
      bytes_used: string;
      text_bytes: string;
    }>(
      `select bytes_used::text as bytes_used, text_bytes::text as text_bytes
         from workspace_usage where workspace_id = $1`,
      [made.workspaceId],
    );
    assert.deepEqual(usage[0], { bytes_used: '59000', text_bytes: '9000' });
  } finally {
    await session.close();
  }
  // The use case refuses the text past the limit before the database does.
  const actor = memberActor(made.accountId, made.workspaceId);
  const refused = await content.transact(actor, made.workspaceId, (tx) =>
    acceptWithDocuments(
      content.documents,
      tx,
      actor,
      changeset(made.workspaceId, [
        revision({
          fileId: randomUUID(),
          path: 'long.md',
          content: markdown('x'.repeat(2000)),
        }),
      ]),
      `text-${made.workspaceId}`,
    ),
  );
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.error.code, 'quota');
});

await test('a managed quota refuses an editor save and permits moving a note to Trash', async () => {
  const made = { accountId: randomUUID(), workspaceId: randomUUID() };
  const editorId = randomUUID();
  await seedWorkspace(database, made.workspaceId, [
    { accountId: made.accountId, role: 'owner' },
    { accountId: editorId, role: 'editor' },
  ]);
  const actor = memberActor(made.accountId, made.workspaceId);
  const editor = memberActor(editorId, made.workspaceId);
  const note = revision({
    fileId: randomUUID(),
    path: 'Operations/Shift handover.md',
    text: '# Shift handover',
  });
  const original = changeset(made.workspaceId, [note]);
  assert.equal(
    (await commitChangeset(content, actor, original, 'before-downgrade')).ok,
    true,
  );
  const record = await identity.operator((tx) =>
    tx.account(made.accountId, '2026-12'),
  );
  assert.ok(record);
  assert.equal(
    await identity.operator((tx) =>
      tx.setControls(made.accountId, record.controls.revision, {
        ...record.controls,
        limitBytes: 1n,
        textLimitBytes: 1n,
        planLimits: { ownedWorkspaces: 1 },
      }),
    ),
    'written',
  );

  const edit = revision({
    fileId: note.fileId,
    path: note.path,
    parents: [note.id],
    text: '# New handover details',
  });
  const update = changeset(made.workspaceId, [edit], {
    expectedHeads: { [note.fileId]: note.id },
  });
  const refused = await commitChangeset(content, editor, update, 'editor-save');
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.equal(refused.error.code, 'managed_quota');

  const tombstone = revision({
    fileId: note.fileId,
    path: note.path,
    parents: [note.id],
    content: note.content,
    deleted: true,
  });
  const removal = changeset(made.workspaceId, [tombstone], {
    expectedHeads: { [note.fileId]: note.id },
  });
  const moved = await commitChangeset(
    content,
    actor,
    removal,
    'after-downgrade',
  );
  assert.equal(moved.ok, true, JSON.stringify(moved));
  const history = await content.transact(actor, made.workspaceId, (tx) =>
    tx.revision(note.id),
  );
  assert.equal(history?.text, '# Shift handover');
});

await test('a commit counts its Markdown and its history as text', async () => {
  const made = await owner();
  const actor = memberActor(made.accountId, made.workspaceId);
  const text = '# Counted\n';
  const accepted = await content.transact(actor, made.workspaceId, (tx) =>
    acceptWithDocuments(
      content.documents,
      tx,
      actor,
      changeset(made.workspaceId, [
        revision({
          fileId: randomUUID(),
          path: 'counted.md',
          content: markdown(text),
        }),
      ]),
      `counted-${made.workspaceId}`,
    ),
  );
  assert.ok(accepted.ok);
  const session = await openSession(database.migrationUrl);
  try {
    const usage = await session.query<{
      bytes_used: string;
      text_bytes: string;
    }>(
      `select bytes_used::text as bytes_used, text_bytes::text as text_bytes
         from workspace_usage where workspace_id = $1`,
      [made.workspaceId],
    );
    // The bytes of the note, one revision and one receipt are all text.
    const expected = String(Buffer.byteLength(text) + 1024 + 512);
    assert.deepEqual(usage[0], { bytes_used: expected, text_bytes: expected });
  } finally {
    await session.close();
  }
});

/** One identity user, as Better Auth would make it, with an address. */
async function identityUser(email: string): Promise<string> {
  const authUserId = `auth-${randomUUID()}`;
  const setup = await openSession(database.migrationUrl);
  try {
    await setup.query(
      `insert into auth_user (id, name, email, email_verified)
       values ($1, 'Person', $2, true)`,
      [authUserId, email],
    );
  } finally {
    await setup.close();
  }
  return authUserId;
}

await test('a new account takes the controls of the configuration', async () => {
  const first = await identityUser(`first-${randomUUID()}@notes.invalid`);
  const lockedSettings = {
    limitBytes: defaultAccountLimitBytes,
    standing: 'locked' as const,
    removeAfterSeconds: 30 * 24 * 60 * 60,
  };
  // An installation that holds accounts already makes no first account, so
  // this one comes through an invitation of the operator.
  const email = `new-${randomUUID()}@notes.invalid`;
  const token = randomUUID();
  const digest = createHash('sha256').update(token).digest('hex');
  await identity.operatorInvite({
    invitationId: randomUUID(),
    tokenDigest: digest,
    email,
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    mailed: false,
  });
  const made = await registerAccount(identity, {
    authUserId: await identityUser(email),
    ground: { kind: 'invitation', tokenDigest: digest },
    accountId: randomUUID(),
    workspaceId: randomUUID(),
    workspaceName: 'Personal',
    newAccount: lockedSettings,
  });
  assert.ok(made.ok);
  const controls = await storedControls(made.value);
  assert.equal(controls.standing, 'locked');
  assert.ok(controls.removal_at !== null);
  const days =
    (controls.removal_at.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
  assert.ok(
    days > 29.9 && days <= 30,
    `the removal is ${String(days)} days away`,
  );
  // A removal time with no locked standing is refused before any write.
  const refused = await registerAccount(identity, {
    authUserId: first,
    ground: { kind: 'open' },
    accountId: randomUUID(),
    workspaceId: randomUUID(),
    workspaceName: 'Personal',
    newAccount: { ...lockedSettings, standing: 'active' },
  });
  assert.deepEqual(refused, {
    ok: false,
    error: { code: 'forbidden', fileIds: [] },
  });
});

await test('an upgraded installation splits its usage and keeps every account active', async () => {
  // Stop at the release before the controls: a copy of the migrations
  // without the entry of migration 0030, then the rows that release wrote.
  const earlier = await mkdtemp(join(tmpdir(), 'tidynotebook-migrations-'));
  const serverUrl = testServerUrl();
  const name = `notesapp_test_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const migrationUrl = await createTestDatabase(serverUrl, name);
  try {
    await cp(migrationsFolder(), earlier, { recursive: true });
    const journalPath = join(earlier, 'meta', '_journal.json');
    const journal: unknown = JSON.parse(await readFile(journalPath, 'utf8'));
    const record: Record<string, unknown> =
      journal !== null && typeof journal === 'object'
        ? Object.fromEntries(Object.entries(journal))
        : {};
    const entries: unknown = record['entries'];
    assert.ok(Array.isArray(entries));
    const upTo = entries.findIndex(
      (entry: unknown) =>
        entry !== null &&
        typeof entry === 'object' &&
        Object.fromEntries(Object.entries(entry))['tag'] ===
          '0030_account_controls',
    );
    assert.ok(upTo > 0, 'the journal names migration 0030');
    await writeFile(
      journalPath,
      JSON.stringify({ ...record, entries: entries.slice(0, upTo) }),
      'utf8',
    );
    const run = {
      documents: createDocumentService(),
      databaseUrl: migrationUrl,
      runtimePassword: testRuntimePassword,
      authPassword: testAuthPassword,
    };
    await runMigrations({ ...run, migrationsFolder: earlier });
    const accountId = randomUUID();
    const workspaceId = randomUUID();
    const objectId = randomUUID();
    const setup = await openSession(migrationUrl);
    try {
      await setup.query(
        'insert into accounts (id, limit_bytes) values ($1, 1000000)',
        [accountId],
      );
      await setup.query(
        `insert into workspaces (id, name, personal) values ($1, 'Personal', true)`,
        [workspaceId],
      );
      // 7000 bytes in all, of which an image holds 5000.
      await setup.query('insert into workspace_usage values ($1, 7000)', [
        workspaceId,
      ]);
      await setup.query(
        `insert into memberships (workspace_id, account_id, role)
         values ($1, $2, 'owner')`,
        [workspaceId, accountId],
      );
      await setup.query(
        `insert into attachment_objects
           (workspace_id, id, digest, size, media_type, state)
         values ($1, $2, $3, 5000, 'image/png', 'finalized')`,
        [workspaceId, objectId, 'a'.repeat(64)],
      );
      await setup.query(
        `insert into contents (workspace_id, digest, kind, size, object_id)
         values ($1, $2, 'attachment', 5000, $3)`,
        [workspaceId, 'a'.repeat(64), objectId],
      );
    } finally {
      await setup.close();
    }
    await runMigrations(run);
    const check = await openSession(migrationUrl);
    try {
      const usage = await check.query<{ text_bytes: string }>(
        'select text_bytes::text as text_bytes from workspace_usage where workspace_id = $1',
        [workspaceId],
      );
      assert.deepEqual(usage, [{ text_bytes: '2000' }]);
      const account = await check.query<{
        standing: string;
        controls_revision: string;
        text_limit_bytes: string | null;
      }>(
        `select standing::text as standing,
                controls_revision::text as controls_revision,
                text_limit_bytes::text as text_limit_bytes
           from accounts where id = $1`,
        [accountId],
      );
      assert.deepEqual(account, [
        { standing: 'active', controls_revision: '1', text_limit_bytes: null },
      ]);
    } finally {
      await check.close();
    }
  } finally {
    await dropTestDatabase(serverUrl, name);
    await rm(earlier, { recursive: true, force: true });
  }
});

/** One account that owns one workspace and is locked. */
async function lockedOwner(): Promise<{
  accountId: string;
  workspaceId: string;
}> {
  const made = await owner();
  assert.equal(
    await writeControls(made.accountId, 1, { standing: 'locked' }),
    'written',
  );
  return made;
}

await test('the database refuses each write of the runtime role for a locked owner', async () => {
  const made = await lockedOwner();
  const session = await openSession(database.runtimeUrl, made.accountId);
  const digest = createHash('sha256').update(randomUUID()).digest('hex');
  try {
    // One statement of each group, as the runtime role would send it with
    // the use case bypassed: the workspace, a published link, the settings
    // of a member, a theme of the account, and the functions of the schema
    // owner that the runtime role calls.
    const refused: readonly (readonly [string, unknown[]])[] = [
      [
        'update workspaces set name = $2 where id = $1',
        [made.workspaceId, 'x'],
      ],
      [
        `insert into publications
           (workspace_id, id, owner_account_id, token_digest, scope_kind, scope_path)
         values ($1, $2, $3, $4, 'folder', 'notes')`,
        [made.workspaceId, randomUUID(), made.accountId, digest],
      ],
      [
        'insert into daily_note_settings (workspace_id, account_id) values ($1, $2)',
        [made.workspaceId, made.accountId],
      ],
      [
        `insert into account_themes (id, account_id, name, palettes)
         values ($1, $2, 'Theme', '{}'::jsonb)`,
        [randomUUID(), made.accountId],
      ],
      ['select notesapp_next_cursor($1)', [made.workspaceId]],
      ['select notesapp_create_workspace($1, $2)', [randomUUID(), 'Second']],
      [
        'select * from notesapp_purge_files($1, array[]::uuid[])',
        [made.workspaceId],
      ],
    ];
    for (const [statement, parameters] of refused) {
      const failure = await session.failure(statement, parameters);
      assert.equal(failure.code, 'NA004', statement);
    }
  } finally {
    await session.close();
  }
  // Active again, the same write goes through.
  assert.equal(
    await writeControls(made.accountId, 2, { standing: 'active' }),
    'written',
  );
  const again = await openSession(database.runtimeUrl, made.accountId);
  try {
    await again.query('update workspaces set name = $2 where id = $1', [
      made.workspaceId,
      'Renamed',
    ]);
  } finally {
    await again.close();
  }
});

await test('the database refuses the staged upload and the finalize of a locked owner', async () => {
  // The upload and an import write an image the same way: the checked bytes
  // go to a staging key of the object store, a row names them, and a
  // finalize promotes them (record 0192). Only the row is a write of the
  // database, so the guard of attachment_objects must refuse it when the
  // store is called directly, with the use case bypassed.
  const made = await owner();
  const root = await mkdtemp(join(tmpdir(), 'tidynotebook-locked-objects-'));
  const objects = openFileObjectStore(root);
  const attachments = openAttachmentStore(database.runtimeUrl, objects, {
    poolSize: 2,
  });
  const actor = memberActor(made.accountId, made.workspaceId);
  const bytes = Buffer.from(randomUUID());
  const digest = createHash('sha256').update(bytes).digest('hex');
  const image = (id: string) => ({
    id,
    digest,
    size: BigInt(bytes.length),
    mediaType: 'image/png' as const,
    width: 1,
    height: 1,
  });
  try {
    // A row that the owner staged while active, to finalize when locked.
    const staged = randomUUID();
    await attachments.stageAttachmentBytes(
      staged,
      Readable.from([bytes]),
      bytes.length,
    );
    await attachments.saveTemporaryAttachment(
      actor,
      made.workspaceId,
      image(staged),
    );
    assert.equal(
      await writeControls(made.accountId, 1, { standing: 'locked' }),
      'written',
    );
    const late = randomUUID();
    await attachments.stageAttachmentBytes(
      late,
      Readable.from([bytes]),
      bytes.length,
    );
    await assert.rejects(
      attachments.saveTemporaryAttachment(actor, made.workspaceId, image(late)),
      (error: unknown) => isLockedRefusal(error),
    );
    await assert.rejects(
      attachments.finalizeAttachmentObject(
        actor,
        made.workspaceId,
        staged,
        digest,
      ),
      (error: unknown) => isLockedRefusal(error),
    );
    const rows = await attachments.getAttachmentObject(
      actor,
      made.workspaceId,
      staged,
    );
    assert.equal(rows?.state, 'temporary');
    assert.equal(
      await attachments.getAttachmentObject(actor, made.workspaceId, late),
      null,
    );
  } finally {
    await attachments.close();
    objects.close();
    await rm(root, { recursive: true, force: true });
  }
});

await test('every table that the runtime role writes carries the guard, or is named open', async () => {
  // A table that a later migration adds and that the runtime role can write
  // fails here until it takes the guard or this list names why it stays open.
  const open = new Map([
    // A locked account keeps its consent and its sessions (record 0201).
    ['account_consents', 'the consent to the legal documents'],
    ['account_audit_events', 'the trail of the sessions of the account'],
    // The counters and the stream reservations hold no data of an account.
    ['attempt_counters', 'the attempt counters of record 0121'],
  ]);
  const session = await openSession(database.migrationUrl);
  try {
    const rows = await session.query<{ table_name: string; guarded: boolean }>(
      `select c.relname as table_name,
              exists (select 1 from pg_trigger t
                       where t.tgrelid = c.oid
                         and t.tgname = c.relname || '_locked_guard') as guarded
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'
          and (has_table_privilege('notesapp_app', c.oid, 'INSERT')
            or has_table_privilege('notesapp_app', c.oid, 'UPDATE')
            or has_table_privilege('notesapp_app', c.oid, 'DELETE')
            or has_any_column_privilege('notesapp_app', c.oid, 'UPDATE'))
        order by 1`,
    );
    assert.ok(rows.length > 10);
    for (const row of rows)
      assert.ok(
        row.guarded || open.has(row.table_name),
        `${row.table_name} takes writes of the runtime role with no guard`,
      );
  } finally {
    await session.close();
  }
});

await test('a link in the workspace of a locked owner opens nothing, whoever made it', async () => {
  const made = await owner();
  const other = await owner();
  const token = randomUUID();
  const digest = createHash('sha256').update(token).digest('hex');
  const setup = await openSession(database.migrationUrl);
  try {
    // A link whose recorded maker is another, active account.
    await setup.query(
      `insert into publications
         (workspace_id, id, owner_account_id, token_digest, scope_kind, scope_path)
       values ($1, $2, $3, $4, 'folder', 'notes')`,
      [made.workspaceId, randomUUID(), other.accountId, digest],
    );
  } finally {
    await setup.close();
  }
  const read = async (): Promise<number> => {
    const reader = await openSession(database.runtimeUrl);
    try {
      return (
        await reader.query('select * from notesapp_publication_by_token($1)', [
          digest,
        ])
      ).length;
    } finally {
      await reader.close();
    }
  };
  assert.equal(await read(), 1);
  assert.equal(
    await writeControls(made.accountId, 1, { standing: 'locked' }),
    'written',
  );
  assert.equal(await read(), 0);
  assert.equal(
    await writeControls(made.accountId, 2, { standing: 'active' }),
    'written',
  );
  assert.equal(await read(), 1);
});

await test('the table holds that an administrator is active, and a promotion unlocks', async () => {
  const made = await lockedOwner();
  const setup = await openSession(database.migrationUrl);
  try {
    const refused = await setup.failure(
      `update accounts set installation_role = 'administrator' where id = $1`,
      [made.accountId],
    );
    assert.equal(refused.code, '23514');
    const email = `promoted-${randomUUID()}@notes.invalid`;
    const authUserId = `auth-${randomUUID()}`;
    await setup.query(
      `insert into auth_user (id, name, email, email_verified)
       values ($1, 'Person', $2, true)`,
      [authUserId, email],
    );
    await setup.query(
      'insert into account_identities (auth_user_id, account_id) values ($1, $2)',
      [authUserId, made.accountId],
    );
    await setup.query(
      `update accounts set removal_at = now() + interval '9 days'
        where id = $1`,
      [made.accountId],
    );
    // The command that brings an operator back in promotes a locked account
    // too: it becomes active, and its removal time goes.
    assert.equal(await identity.operatorPromote(email), made.accountId);
  } finally {
    await setup.close();
  }
  const controls = await storedControls(made.accountId);
  assert.equal(controls.standing, 'active');
  assert.equal(controls.removal_at, null);
  assert.equal(controls.controls_revision, '3');
});

for (const ground of ['open', 'invitation'] as const) {
  await test(`${ground} registration stamps one fixed trial and expiry is independent of login`, async () => {
    const email = `trial-${randomUUID()}@notes.invalid`;
    const authUserId = await identityUser(email);
    const digest = createHash('sha256').update(randomUUID()).digest('hex');
    if (ground === 'invitation') {
      await identity.operatorInvite({
        invitationId: randomUUID(),
        tokenDigest: digest,
        email,
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
        mailed: false,
      });
    } else {
      await identity.applyRegistrationPolicy('open');
    }
    const request = {
      authUserId,
      ground:
        ground === 'open'
          ? { kind: 'open' as const }
          : { kind: 'invitation' as const, tokenDigest: digest },
      accountId: randomUUID(),
      workspaceId: randomUUID(),
      workspaceName: 'Personal',
      newAccount: {
        limitBytes: defaultAccountLimitBytes,
        standing: 'active' as const,
        trialSeconds: 14 * 86400,
        textLimitBytes: 2000000000n,
        publishedTransferLimitBytes: 10000000000n,
        downloadLimitBytes: 20000000000n,
        features: { teams: false, collaboration: false },
        removeAfterSeconds: 30 * 86400,
      },
    };
    const [first, retry] = await Promise.all([
      identity.register(request),
      identity.register(request),
    ]);
    assert.equal(first, request.accountId);
    assert.equal(retry, first);
    const setup = await openSession(database.migrationUrl);
    try {
      const rows = await setup.query<{
        access: string;
        removal: string;
        standing: string;
        events: string;
      }>(
        `select extract(epoch from trial_ends_at-created_at)::bigint::text as access,
          extract(epoch from trial_removal_at-created_at)::bigint::text as removal,
          standing, (select count(*) from account_events where account_id = a.id)::text as events
         from accounts a where id = $1`,
        [first],
      );
      assert.deepEqual(rows[0], {
        access: '1209600',
        removal: '2592000',
        standing: 'active',
        events: ground === 'open' ? '2' : '1',
      });
      const initial = await storedControls(request.accountId);
      assert.equal(initial.text_limit_bytes, '2000000000');
      assert.equal(initial.published_transfer_limit_bytes, '10000000000');
      assert.equal(initial.download_limit_bytes, '20000000000');
      assert.equal(initial.teams, false);
      assert.equal(initial.collaboration, false);
      assert.equal(
        (await identity.sessionStanding(authUserId))?.standing,
        'active',
      );
      // At equality, access is already locked. The sweep has not run.
      const boundary = await setup.query<{ standing: string; state: string }>(
        `update accounts a set trial_ends_at = statement_timestamp(),
          trial_removal_at = created_at + interval '30 days'
         where id = $1 returning notesapp_effective_standing(a)::text as standing,
           notesapp_trial_state(a) as state`,
        [first],
      );
      assert.deepEqual(boundary[0], { standing: 'locked', state: 'expired' });
      assert.equal(
        (await identity.sessionStanding(authUserId))?.standing,
        'locked',
      );
      const member = await openSession(database.runtimeUrl, request.accountId);
      try {
        const writable = await member.query<{ writable: boolean }>(
          'select notesapp_workspace_writable($1) as writable',
          [request.workspaceId],
        );
        assert.equal(writable[0]?.writable, false);
      } finally {
        await member.close();
      }
      assert.deepEqual(await identity.expireTrialAccounts(), [
        request.accountId,
      ]);
      assert.deepEqual(await identity.expireTrialAccounts(), []);
      assert.equal(await identity.expireTrials(), 0);
      const expired = await storedControls(request.accountId);
      assert.equal(expired.standing, 'locked');
      assert.equal(expired.controls_revision, '2');
      const deadline = await setup.query<{ same: boolean }>(
        "select removal_at = created_at + interval '30 days' as same from accounts where id = $1",
        [first],
      );
      assert.equal(deadline[0]?.same, true);
      // A paid write that read pre-expiry state must retry with revision 2.
      assert.equal(
        await writeControls(request.accountId, 1, { standing: 'active' }),
        'changed',
      );
      assert.equal(
        await writeControls(request.accountId, 2, { standing: 'active' }),
        'written',
      );
      assert.equal(await identity.expireTrials(), 0);
      assert.equal(
        (await identity.sessionStanding(authUserId))?.standing,
        'active',
      );
      // Reprocessing and a new invitation cannot reset the trial or its controls.
      assert.equal(await identity.register(request), first);
      assert.equal(
        (await storedControls(request.accountId)).controls_revision,
        '3',
      );
    } finally {
      await setup.close();
    }
  });
}

await test('a paid controls write and expiry serialize without a stale lock', async () => {
  const made = await owner();
  const setup = await openSession(database.migrationUrl);
  try {
    await setup.query(
      "update accounts set trial_ends_at=statement_timestamp(), trial_removal_at=created_at + interval '30 days' where id=$1",
      [made.accountId],
    );
    const [, paid] = await Promise.all([
      identity.expireTrials(),
      writeControls(made.accountId, 1, { standing: 'active' }),
    ]);
    if (paid === 'changed') {
      assert.equal(
        await writeControls(made.accountId, 2, { standing: 'active' }),
        'written',
      );
    } else assert.equal(paid, 'written');
    assert.equal(await identity.expireTrials(), 0);
    const controls = await storedControls(made.accountId);
    assert.equal(controls.standing, 'active');
    assert.equal(controls.removal_at, null);
    const ended = await setup.query<{ state: string }>(
      'select notesapp_trial_state(a) as state from accounts a where id=$1',
      [made.accountId],
    );
    assert.equal(ended[0]?.state, 'ended');
  } finally {
    await setup.close();
  }
});

await test('administrator promotion ends a trial before any later sweep', async () => {
  const email = `trial-admin-${randomUUID()}@notes.invalid`;
  const authUserId = await identityUser(email);
  await identity.applyRegistrationPolicy('open');
  const accountId = await identity.register({
    authUserId,
    ground: { kind: 'open' },
    accountId: randomUUID(),
    workspaceId: randomUUID(),
    workspaceName: 'Personal',
    newAccount: {
      limitBytes: defaultAccountLimitBytes,
      standing: 'active',
      trialSeconds: 1209600,
      removeAfterSeconds: 2592000,
    },
  });
  assert.ok(accountId);
  assert.equal(await identity.operatorPromote(email), accountId);
  const setup = await openSession(database.migrationUrl);
  try {
    await setup.query(
      'update accounts set trial_ends_at=statement_timestamp() where id=$1',
      [accountId],
    );
    assert.equal(await identity.expireTrials(), 0);
    assert.equal(
      (await identity.sessionStanding(authUserId))?.standing,
      'active',
    );
    const ended = await setup.query<{ state: string }>(
      'select notesapp_trial_state(a) as state from accounts a where id=$1',
      [accountId],
    );
    assert.equal(ended[0]?.state, 'ended');
  } finally {
    await setup.close();
  }
});

for (const sweepFirst of [false, true]) {
  await test(`a quota-only admin update keeps trial access before expiry and locked access after expiry with sweep first=${String(sweepFirst)}`, async () => {
    const administrator = await owner();
    const member = await owner();
    const setup = await openSession(database.migrationUrl);
    let admin: TestSession | null = null;
    try {
      await setup.query(
        "update accounts set installation_role='administrator' where id=$1",
        [administrator.accountId],
      );
      await setup.query(
        "update accounts set trial_ends_at=created_at + interval '14 days', trial_removal_at=created_at + interval '30 days' where id=$1",
        [member.accountId],
      );
      admin = await openSession(database.runtimeUrl, administrator.accountId);
      const read = async () => {
        const rows = await setup.query<{
          state: string;
          effective: string;
          trial_end: string;
          removal_deadline: string;
          unended: boolean;
        }>(
          `select notesapp_trial_state(a) as state,
          notesapp_effective_standing(a)::text as effective,
          trial_ends_at::text as trial_end, trial_removal_at::text as removal_deadline,
          trial_ended_at is null as unended from accounts a where id=$1`,
          [member.accountId],
        );
        assert.ok(rows[0]);
        return rows[0];
      };
      const original = await read();
      await admin.query('select notesapp_set_account_limit($1, $2::bigint)', [
        member.accountId,
        (defaultAccountLimitBytes + 1n).toString(),
      ]);
      const active = await read();
      assert.deepEqual(active, original);
      assert.equal(active.state, 'active');
      assert.equal(active.effective, 'active');
      // Move only this disposable fixture to the exact access deadline.
      await setup.query(
        'update accounts set trial_ends_at=statement_timestamp() where id=$1',
        [member.accountId],
      );
      const expired = await read();
      assert.equal(expired.state, 'expired');
      assert.equal(expired.effective, 'locked');
      if (sweepFirst) assert.equal(await identity.expireTrials(), 1);
      await admin.query('select notesapp_set_account_limit($1, $2::bigint)', [
        member.accountId,
        (defaultAccountLimitBytes + 2n).toString(),
      ]);
      assert.deepEqual(await read(), expired);
      if (!sweepFirst) assert.equal(await identity.expireTrials(), 1);
      assert.equal(await identity.expireTrials(), 0);
      assert.deepEqual(await read(), expired);
      const stored = await storedControls(member.accountId);
      assert.equal(stored.standing, 'locked');
      const deadline = await setup.query<{ same: boolean }>(
        'select removal_at=trial_removal_at as same from accounts where id=$1',
        [member.accountId],
      );
      assert.equal(deadline[0]?.same, true);
      // An explicit revision-checked access grant still ends the trial.
      assert.equal(
        await writeControls(
          member.accountId,
          Number(stored.controls_revision),
          { standing: 'active' },
        ),
        'written',
      );
      const granted = await read();
      assert.equal(granted.state, 'ended');
      assert.equal(granted.effective, 'active');
      assert.equal(granted.trial_end, expired.trial_end);
      assert.equal(granted.removal_deadline, original.removal_deadline);
      assert.equal(await identity.expireTrials(), 0);
    } finally {
      await admin?.close();
      await setup.close();
    }
  });
}

await identity.close();
await content.close();
await database.destroy();
