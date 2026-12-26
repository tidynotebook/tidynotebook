import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test, type TestContext } from 'node:test';
import pg from 'pg';
import {
  addReadOnlyFolder,
  commitChangeset,
  createWorkspace,
  deleteWorkspace,
  listAppChanges,
  listWorkspaces,
  purgeFiles,
  restoreRevision,
  runWorkspaceErasure,
  searchFiles,
  startSnapshot,
  type InviteRole,
  type Role,
} from '@tidynotebook/core';
import {
  actorOf,
  addMember,
  connectApp,
  signUp,
  type TestAccount,
} from '../testing/accounts.ts';
import {
  changeNote,
  changeNotes,
  newNote,
  refusalOf,
  restoreNote,
  rowsOf,
  valueOf,
  writeNote,
  writeTask,
} from '../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import { createDocumentService } from './document-service.ts';
import {
  openIdentityStore,
  type IdentityStoreHandle,
} from './identity-store.ts';
import {
  openWorkspaceStore,
  type WorkspaceStoreHandle,
} from './workspace-store/index.ts';

let database: TestDatabase;
let identities: IdentityStoreHandle;
let store: WorkspaceStoreHandle;

before(async () => {
  database = await openTestDatabase();
  identities = openIdentityStore(database.appUrl);
  store = openWorkspaceStore(database.appUrl, createDocumentService());
});
after(async () => {
  await identities.close();
  await store.close();
  await database[Symbol.asyncDispose]();
});

/** Invites an account and accepts the invitation as that account. */
async function share(
  owner: TestAccount,
  workspaceId: string,
  invited: TestAccount,
  role: InviteRole,
): Promise<void> {
  const invitationId = randomUUID();
  const invite = await identities.collaboration(
    actorOf(owner, workspaceId, 'owner'),
    workspaceId,
    (tx) =>
      tx.createInvite({
        invitationId,
        email: invited.email,
        role,
        digest: createHash('sha256').update(invitationId).digest('hex'),
        seal: 'sealed',
      }),
  );
  assert.equal(invite.outcome, 'created');
  const joined = await identities.collaboration(
    actorOf(invited, workspaceId, role),
    null,
    (tx) => tx.answerInvite(invitationId, true),
  );
  assert.equal(joined?.role, role);
}

const roleOf = (account: TestAccount, workspaceId: string) =>
  identities.collaboration(
    actorOf(account, workspaceId, 'viewer'),
    workspaceId,
    (tx) => tx.role(),
  );

async function save(
  account: TestAccount,
  workspaceId: string,
  claimed: Role,
  path: string,
): Promise<string | undefined> {
  const input = newNote(workspaceId, path, 'Text');
  return refusalOf(
    await commitChangeset(
      store,
      actorOf(account, workspaceId, claimed),
      input,
      input.mutationId,
    ),
  );
}

void test('a member has the access of its current role', async () => {
  const owner = await signUp(database, 'olive');
  const member = await signUp(database, 'mika');
  const stranger = await signUp(database, 'sasha');
  const { workspaceId } = owner;
  await share(owner, workspaceId, member, 'editor');

  assert.equal(await save(member, workspaceId, 'editor', 'one.md'), undefined);
  const change = (
    by: TestAccount,
    of: TestAccount,
    role: InviteRole | null,
    leave = false,
  ) =>
    identities.collaboration(
      actorOf(by, workspaceId, 'admin'),
      workspaceId,
      (tx) => tx.changeMember(of.accountId, role, leave),
    );
  assert.equal(await change(member, member, 'admin'), 'forbidden');
  assert.equal(await change(owner, member, 'viewer'), 'ok');
  assert.equal(await roleOf(member, workspaceId), 'viewer');
  // The session still claims the old role, and the stored role decides.
  assert.equal(
    await save(member, workspaceId, 'editor', 'two.md'),
    'forbidden',
  );
  const page = await identities.collaboration(
    actorOf(member, workspaceId, 'viewer'),
    workspaceId,
    (tx) => tx.memberOverview(null),
  );
  assert.deepEqual(
    page.members.map(({ email, role }) => [email, role]),
    [
      [owner.email, 'owner'],
      [member.email, 'viewer'],
    ],
  );

  assert.equal(await change(owner, member, null), 'ok');
  assert.equal(await roleOf(member, workspaceId), null);
  for (const outsider of [member, stranger])
    await assert.rejects(save(outsider, workspaceId, 'owner', 'three.md'), {
      name: 'WorkspaceUnavailableError',
    });
});

void test('a deleted workspace is closed at once and then loses each row', async () => {
  const owner = await signUp(database, 'noor');
  const member = await signUp(database, 'robin');
  const workspaceId = randomUUID();
  const actor = actorOf(owner, workspaceId, 'owner');
  valueOf(
    await createWorkspace(identities, actor, { workspaceId, name: 'Old' }),
  );
  await share(owner, workspaceId, member, 'editor');
  const kept = await writeNote(
    store,
    actorOf(owner, owner.workspaceId, 'owner'),
    owner.workspaceId,
    'kept.md',
    'Stays',
  );
  const note = await writeNote(
    store,
    actor,
    workspaceId,
    'a.md',
    'See [b](b.md)',
  );
  await store.settleSearchWords();
  await writeNote(store, actor, workspaceId, 'c.md', 'These words wait');
  valueOf(await startSnapshot(store, actor, workspaceId, { syncVersion: 2 }));
  valueOf(await addReadOnlyFolder(store, actor, workspaceId, 'Work'));
  const taskId = randomUUID();
  valueOf(
    await writeTask(store, actor, workspaceId, taskId, {
      kind: 'create',
      task: {
        id: taskId,
        occurrenceId: randomUUID(),
        title: 'T',
        position: 'a',
        due: { date: '2030-01-01', time: '08:00' },
        reminders: [{ id: randomUUID(), kind: 'relative', minutes: 10 }],
      },
    }),
  );
  valueOf(
    await store.publishedLinks.create(actor, workspaceId, {
      tokenDigest: createHash('sha256').update(workspaceId).digest('hex'),
      scope: { kind: 'note', fileId: note.fileId },
      passwordDigest: 'digest',
      expiresAt: null,
    }),
  );

  assert.equal(
    refusalOf(
      await deleteWorkspace(
        identities,
        actorOf(member, workspaceId, 'admin'),
        workspaceId,
      ),
    ),
    'forbidden',
  );
  const words = await rowsOf(database, workspaceId);
  for (const table of ['note_terms', 'search_words', 'search_word_changes'])
    assert.ok((words[table] ?? 0) > 0, table);
  valueOf(await deleteWorkspace(identities, actor, workspaceId));
  for (const account of [owner, member]) {
    const page = valueOf(
      await listWorkspaces(identities, actorOf(account, workspaceId, 'owner')),
    );
    assert.deepEqual(
      page.workspaces.map((workspace) => workspace.workspaceId),
      [account.workspaceId],
    );
    await assert.rejects(
      searchFiles(
        store,
        actorOf(account, workspaceId, 'owner'),
        workspaceId,
        'b',
      ),
      { name: 'WorkspaceUnavailableError' },
    );
  }

  const failures: string[] = [];
  const outcome = await runWorkspaceErasure(identities, {
    queue: () => undefined,
    overdue: () => undefined,
    failed: (errorClass) => failures.push(errorClass),
  });
  assert.deepEqual([outcome, failures], ['completed', []]);
  // The operator feed keeps its seat events, and the queue row waits for the
  // scan of the object store.
  const left = Object.entries(await rowsOf(database, workspaceId));
  assert.deepEqual(
    left.filter(([, rows]) => rows > 0).map(([table]) => table),
    ['account_events', 'workspace_erasures'],
  );
  assert.deepEqual(
    valueOf(
      await searchFiles(
        store,
        actorOf(owner, owner.workspaceId, 'owner'),
        owner.workspaceId,
        'stays',
      ),
    ).hits.map(({ fileId }) => fileId),
    [kept.fileId],
  );
});

void test('an operator turns a feature off with a reason and removes the switch', async () => {
  assert.equal((await identities.disabledFeatures()).size, 0);
  await identities.operatorSwitchFeature('sign-up', 'Too many accounts');
  await identities.operatorSwitchFeature('archive-intake', 'An import fault');
  await identities.operatorSwitchFeature('archive-intake', null);
  const disabled = await identities.disabledFeatures();
  assert.deepEqual([...disabled.keys()], ['sign-up']);
  assert.equal(disabled.get('sign-up')?.reason, 'Too many accounts');
  assert.ok(disabled.get('sign-up')?.at instanceof Date);
  await identities.operatorSwitchFeature('sign-up', null);
  assert.equal((await identities.disabledFeatures()).size, 0);
});

void test('only the operator command can switch a feature', async () => {
  const pool = new pg.Pool({ connectionString: database.appUrl, max: 1 });
  try {
    await assert.rejects(
      pool.query("select notesapp_switch_feature('sign-up', 'A fault')"),
      { code: '42501' },
    );
  } finally {
    await pool.end();
  }
});

void test('an account always keeps one workspace', async () => {
  const owner = await signUp(database, 'last');
  const actor = actorOf(owner, owner.workspaceId, 'owner');
  assert.equal(
    refusalOf(await deleteWorkspace(identities, actor, owner.workspaceId)),
    'last_workspace',
  );
  await assert.rejects(
    identities.workspace(actor, owner.workspaceId, (tx) => tx.destroy()),
  );
  assert.equal(await roleOf(owner, owner.workspaceId), 'owner');
});

/** The statements that the transactions of `run` send. */
async function statementsOf(
  t: TestContext,
  run: () => Promise<unknown>,
): Promise<readonly string[]> {
  const query = t.mock.method(pg.Client.prototype, 'query');
  await run();
  const sent = query.mock.calls.map((call) =>
    JSON.stringify(call.arguments, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    ),
  );
  query.mock.restore();
  assert.ok(sent.length > 0);
  return sent;
}

/** The advisory locks that the transactions of `run` ask for. */
async function advisoryLocksOf(
  t: TestContext,
  run: () => Promise<unknown>,
): Promise<number> {
  const sent = await statementsOf(t, run);
  return sent.filter((text) => text.includes('pg_advisory_xact')).length;
}

async function bodyOf(name: string): Promise<string> {
  const { rows } = await database.admin.query<{ body: string }>(
    'select prosrc as body from pg_proc where proname = $1',
    [name],
  );
  return rows[0]?.body ?? assert.fail();
}

void test('a live-note check and the list of links take no workspace lock', async (t) => {
  const owner = await signUp(database, 'lara');
  const { workspaceId } = owner;
  const actor = actorOf(owner, workspaceId, 'owner');
  const note = await writeNote(store, actor, workspaceId, 'live.md', 'Text');
  const check = (options?: { readonly workspaceLock: false }) =>
    identities.collaboration(
      actor,
      workspaceId,
      async (tx) => [
        (await tx.liveNoteAccess(note.fileId))?.role,
        (await tx.liveNote(note.fileId))?.head,
      ],
      options,
    );
  assert.deepEqual(await check({ workspaceLock: false }), ['owner', note.head]);
  assert.equal(
    await advisoryLocksOf(t, () => check({ workspaceLock: false })),
    0,
  );
  assert.equal(
    await advisoryLocksOf(t, () =>
      store.publishedLinks.list(actor, workspaceId),
    ),
    0,
  );
  assert.ok((await advisoryLocksOf(t, () => check())) > 0);
});

void test('a client binding takes no workspace lock and ends with its note', async () => {
  const owner = await signUp(database, 'bodil');
  const { workspaceId } = owner;
  const actor = actorOf(owner, workspaceId, 'owner');
  const note = await writeNote(store, actor, workspaceId, 'bound.md', 'Text');
  const bind = (clientId: number) =>
    identities.collaboration(
      actor,
      workspaceId,
      (tx) => tx.bindNoteClient(note.fileId, 1, clientId),
      { workspaceLock: false },
    );
  assert.equal(await bind(7), true);
  assert.doesNotMatch(await bodyOf('notesapp_bind_note_client'), /pg_advisory/);
  assert.equal(
    (await rowsOf(database, workspaceId))['note_client_bindings'],
    1,
  );

  valueOf(await changeNote(store, actor, workspaceId, note, 'delete'));
  valueOf(
    await purgeFiles(
      store,
      actor,
      workspaceId,
      [note.fileId],
      randomUUID(),
      'purge',
    ),
  );
  assert.equal(await bind(8), false);
  assert.equal(
    (await rowsOf(database, workspaceId))['note_client_bindings'] ?? 0,
    0,
  );
});

// The database of these tests has one session, so no test can hold two locks
// at the same time. These checks keep the two halves of the lock rule.
void test('a client binding can pass a save and cannot pass a permanent deletion', async (t) => {
  const owner = await signUp(database, 'signe');
  const { workspaceId } = owner;
  const actor = actorOf(owner, workspaceId, 'owner');
  const saved = await statementsOf(t, () =>
    writeNote(store, actor, workspaceId, 'saved.md', 'Text'),
  );
  const locks = saved.filter((text) => / for (no key )?update/i.test(text));
  assert.equal(locks.length, 1);
  assert.match(locks[0] ?? '', /from \\"files\\".* for no key update/i);

  assert.match(
    await bodyOf('notesapp_bind_note_client'),
    /FROM public\.files[^;]*FOR KEY SHARE;/,
  );
  assert.match(
    await bodyOf('notesapp_purge_files'),
    /DELETE FROM public\.files\b[^]*DELETE FROM public\.note_client_bindings\b/,
  );
});

void test('the owner of a grant reads the changes of its app, page by page, until the access ends', async () => {
  const person = await signUp(database, 'app-owner');
  const { workspaceId } = person;
  const actor = actorOf(person, workspaceId, 'owner');
  const grantId = await connectApp(database, person, 'Paper Boat');
  const app = { ...actor, appGrantId: grantId };

  const plan = await writeNote(store, actor, workspaceId, 'plan.md', 'One');
  await writeNote(store, actor, workspaceId, 'index.md', '[Plan](plan.md)');
  const edited = valueOf(
    await changeNote(store, app, workspaceId, plan, { text: 'Two' }),
  ).revisions[0];
  assert.ok(edited);
  const moved = valueOf(
    await changeNote(
      store,
      app,
      workspaceId,
      { ...plan, head: edited.revisionId },
      { text: 'Two', path: 'Work/plan.md' },
    ),
  ).revisions.find((revision) => revision.fileId === plan.fileId);
  assert.ok(moved);
  const made = await writeNote(store, app, workspaceId, 'made.md', 'New');
  const gone = valueOf(
    await changeNote(store, actor, workspaceId, made, 'delete'),
  ).revisions[0];
  assert.ok(gone);

  const read = async (cursor: string | null, limit: number) =>
    valueOf(
      await listAppChanges(identities, actor, grantId, { cursor, limit }),
    );
  const all = await read(null, 50);
  assert.equal(all.clientName, 'Paper Boat');
  assert.equal(all.nextCursor, null);
  const facts = all.changes.map((change) => [
    change.before?.path ?? null,
    change.path,
    change.linkUpdate,
    change.file.path,
    change.file.deleted,
  ]);
  assert.deepEqual(facts[0], [null, 'made.md', false, 'made.md', true]);
  assert.deepEqual(
    new Set(facts.slice(1, 3).map((fact) => JSON.stringify(fact))),
    new Set([
      '["plan.md","Work/plan.md",false,"Work/plan.md",false]',
      '["index.md","index.md",true,"index.md",false]',
    ]),
  );
  assert.deepEqual(all.changes[3]?.before, {
    revisionId: plan.head,
    path: 'plan.md',
    deleted: false,
    sameApp: false,
  });
  assert.equal(
    all.changes.find(({ revisionId }) => revisionId === moved.revisionId)
      ?.before?.sameApp,
    true,
  );
  assert.equal(all.changes[3]?.file.headRevisionId, moved.revisionId);
  assert.deepEqual(
    all.changes.map((change) => change.kind),
    ['note', 'note', 'note', 'note'],
  );

  const paged = [];
  let cursor: string | null = null;
  do {
    const page = await read(cursor, 1);
    paged.push(...page.changes);
    cursor = page.nextCursor;
  } while (cursor !== null);
  assert.deepEqual(paged, all.changes);

  const other = await signUp(database, 'app-stranger');
  const page = { cursor: null, limit: null };
  assert.equal(
    refusalOf(
      await listAppChanges(
        identities,
        actorOf(other, other.workspaceId, 'owner'),
        grantId,
        page,
      ),
    ),
    'not_found',
  );
  await database.admin.query('delete from auth_oauth_consent where id = $1', [
    grantId,
  ]);
  assert.equal(
    refusalOf(await listAppChanges(identities, actor, grantId, page)),
    'not_found',
  );
});

void test('the changes of an app stay with its owner, and only in workspaces that the owner is in', async () => {
  const person = await signUp(database, 'app-member');
  const host = await signUp(database, 'app-host');
  await addMember(database, host.workspaceId, person, 'editor');
  const grantId = await connectApp(database, person, 'Paper Boat');
  const app = (workspaceId: string) => ({
    ...actorOf(person, workspaceId, 'editor'),
    appGrantId: grantId,
  });
  await writeNote(
    store,
    app(person.workspaceId),
    person.workspaceId,
    'own.md',
    'Own',
  );
  await writeNote(
    store,
    app(host.workspaceId),
    host.workspaceId,
    'shared.md',
    'Shared',
  );

  /** Asks the function itself, which must not trust its caller. */
  const pathsFor = async (accountId: string) => {
    const client = new pg.Client({ connectionString: database.appUrl });
    await client.connect();
    try {
      await client.query('begin');
      await client.query("select set_config('notesapp.account_id', $1, true)", [
        accountId,
      ]);
      const { rows } = await client.query<{ path: string }>(
        'select path from notesapp_app_changes($1, null, null, null, 50)',
        [grantId],
      );
      return rows.map(({ path }) => path).sort();
    } finally {
      await client.end();
    }
  };
  assert.deepEqual(await pathsFor(person.accountId), ['own.md', 'shared.md']);
  assert.deepEqual(await pathsFor(host.accountId), []);

  await database.admin.query(
    'delete from memberships where workspace_id = $1 and account_id = $2',
    [host.workspaceId, person.accountId],
  );
  assert.deepEqual(await pathsFor(person.accountId), ['own.md']);
});

void test('a version that comes back at its old path keeps its links', async () => {
  const person = await signUp(database, 'link-keeper');
  const { workspaceId } = person;
  const actor = actorOf(person, workspaceId, 'owner');
  await writeNote(store, actor, workspaceId, 'X.md', 'X');
  const text = '[X](X.md) and [me](Plan.md)';
  const plan = await writeNote(store, actor, workspaceId, 'Plan.md', text);
  const read = async () => {
    const { rows } = await database.admin.query<{ path: string; text: string }>(
      `select f.path, c.markdown as text from files f
         join revisions r on r.workspace_id = f.workspace_id and r.id = f.head_revision_id
         join contents c on c.workspace_id = r.workspace_id and c.digest = r.content_digest
        where f.id = $1`,
      [plan.fileId],
    );
    return rows[0];
  };
  const back = async (head: string, path: string) => {
    const mutationId = randomUUID();
    const saved = valueOf(
      await restoreRevision(
        store,
        actor,
        {
          workspaceId,
          fileId: plan.fileId,
          targetRevisionId: plan.head,
          expectedHead: head,
          revisionId: randomUUID(),
          path,
          message: null,
          ids: {
            mutationId,
            deviceId: randomUUID(),
            clientTime: new Date().toISOString(),
          },
        },
        mutationId,
      ),
    ).revisions.find(({ fileId }) => fileId === plan.fileId);
    assert.ok(saved);
    return saved.revisionId;
  };
  const moved = valueOf(
    await changeNote(store, actor, workspaceId, plan, {
      text,
      path: 'Work/Plan.md',
    }),
  ).revisions.find(({ fileId }) => fileId === plan.fileId);
  assert.ok(moved);
  assert.equal((await read())?.text, '[X](../X.md) and [me](Plan.md)');

  const head = await back(moved.revisionId, 'Plan.md');
  assert.deepEqual(await read(), { path: 'Plan.md', text });
  await back(head, 'Old/Plan.md');
  assert.deepEqual(await read(), {
    path: 'Old/Plan.md',
    text: '[X](../X.md) and [me](Plan.md)',
  });
});

void test('two notes that change places keep the links of the version that comes back', async () => {
  const person = await signUp(database, 'place-keeper');
  const { workspaceId } = person;
  const actor = actorOf(person, workspaceId, 'owner');
  await writeNote(store, actor, workspaceId, 'X.md', 'X');
  const text = '[X](X.md)';
  const plan = await writeNote(store, actor, workspaceId, 'Plan.md', text);
  const headOf = (saved: Awaited<ReturnType<typeof changeNote>>, id: string) =>
    valueOf(saved).revisions.find(({ fileId }) => fileId === id)?.revisionId ??
    assert.fail();
  const drafted = headOf(
    await changeNote(store, actor, workspaceId, plan, {
      text,
      path: 'Draft.md',
    }),
    plan.fileId,
  );
  const other = await writeNote(store, actor, workspaceId, 'Plan.md', 'Other');
  valueOf(
    await changeNotes(store, actor, workspaceId, [
      { note: other, text: 'Other', path: 'Archive/Other.md' },
      {
        note: { ...plan, head: drafted },
        text,
        path: 'Plan.md',
        restoredFrom: plan.head,
      },
    ]),
  );
  const { rows } = await database.admin.query<{ path: string; text: string }>(
    `select f.path, c.markdown as text from files f
       join revisions r on r.workspace_id = f.workspace_id and r.id = f.head_revision_id
       join contents c on c.workspace_id = r.workspace_id and c.digest = r.content_digest
      where f.id = $1`,
    [plan.fileId],
  );
  assert.deepEqual(rows, [{ path: 'Plan.md', text }]);
});

void test('an edit in the same changeset as a move is not an update of links', async () => {
  const person = await signUp(database, 'app-editor');
  const { workspaceId } = person;
  const actor = actorOf(person, workspaceId, 'owner');
  const grantId = await connectApp(database, person, 'Paper Boat');
  const one = await writeNote(store, actor, workspaceId, 'one.md', 'One');
  const two = await writeNote(store, actor, workspaceId, 'two.md', 'Two');
  await writeNote(store, actor, workspaceId, 'index.md', '[One](one.md)');
  valueOf(
    await changeNotes(store, { ...actor, appGrantId: grantId }, workspaceId, [
      { note: one, text: 'One', path: 'Work/one.md' },
      { note: two, text: 'Two by the app', path: 'two.md' },
    ]),
  );
  const { changes } = valueOf(
    await listAppChanges(identities, actor, grantId, {
      cursor: null,
      limit: null,
    }),
  );
  assert.deepEqual(
    Object.fromEntries(
      changes.map(({ path, linkUpdate }) => [path, linkUpdate]),
    ),
    { 'Work/one.md': false, 'two.md': false, 'index.md': true },
  );
});

void test('only the server marks an update of links, whatever message the app sends', async () => {
  const person = await signUp(database, 'app-messenger');
  const { workspaceId } = person;
  const actor = actorOf(person, workspaceId, 'owner');
  const grantId = await connectApp(database, person, 'Paper Boat');
  const app = { ...actor, appGrantId: grantId };
  const write = (path: string, text: string) =>
    writeNote(store, actor, workspaceId, path, text);
  const moved = await write('moved.md', 'Moved');
  const edited = await write('edited.md', 'Edited');
  const restored = await write('restored.md', 'First');
  await write('index.md', '[Moved](moved.md)');
  const second = valueOf(
    await changeNote(store, actor, workspaceId, restored, { text: 'Second' }),
  ).revisions[0]?.revisionId;
  const message = 'Keep links after move.';
  valueOf(
    await changeNotes(store, app, workspaceId, [
      { note: moved, text: 'Moved', path: 'Work/moved.md', message },
      { note: edited, text: 'By the app', path: 'edited.md', message },
      {
        note: { ...restored, head: second ?? assert.fail() },
        text: 'First',
        path: 'restored.md',
        restoredFrom: restored.head,
        message,
      },
    ]),
  );
  const made = newNote(workspaceId, 'made.md', 'Made');
  const imported = {
    ...made,
    revisions: made.revisions.map((one) => ({ ...one, message })),
  };
  valueOf(await commitChangeset(store, app, imported, imported.mutationId));
  const { changes } = valueOf(
    await listAppChanges(identities, actor, grantId, {
      cursor: null,
      limit: null,
    }),
  );
  assert.deepEqual(
    Object.fromEntries(
      changes.map(({ path, linkUpdate }) => [path, linkUpdate]),
    ),
    {
      'Work/moved.md': false,
      'edited.md': false,
      'restored.md': false,
      'made.md': false,
      'index.md': true,
    },
  );
});

void test('a version that the app brings back is its own change, and not an undo', async () => {
  const person = await signUp(database, 'app-restorer');
  const { workspaceId } = person;
  const actor = actorOf(person, workspaceId, 'owner');
  const grantId = await connectApp(database, person, 'Paper Boat');
  const app = { ...actor, appGrantId: grantId };
  const plan = await writeNote(store, actor, workspaceId, 'plan.md', 'One');
  const headAfter = async (writer: typeof actor, head: string, text: string) =>
    valueOf(
      await changeNote(store, writer, workspaceId, { ...plan, head }, { text }),
    ).revisions[0]?.revisionId ?? assert.fail();
  const edited = await headAfter(app, plan.head, 'Two');
  const words = await headAfter(actor, edited, 'Two and my words');
  const newest = async () =>
    valueOf(
      await listAppChanges(identities, actor, grantId, {
        cursor: null,
        limit: null,
      }),
    ).changes[0];

  const byApp = await restoreNote(
    store,
    app,
    workspaceId,
    { ...plan, head: words },
    edited,
  );
  const change = await newest();
  assert.equal(change?.revisionId, byApp.head);
  assert.equal(change.before?.revisionId, words);
  assert.equal(change.file.headRevisionId, byApp.head);
  assert.equal(change.file.restoredFrom, null);

  const undone = await restoreNote(store, actor, workspaceId, byApp, words);
  assert.equal((await newest())?.file.restoredFrom, words);

  const text = 'Later words of the person';
  await changeNotes(store, actor, workspaceId, [
    { note: undone, text, path: 'plan.md', restoredFrom: byApp.head },
  ]);
  const later = (await newest())?.file;
  assert.notEqual(later?.headRevisionId, undone.head);
  assert.equal(later?.restoredFrom, null);
});
