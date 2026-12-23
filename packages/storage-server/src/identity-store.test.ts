import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import {
  commitChangeset,
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  runWorkspaceErasure,
  searchFiles,
  startSnapshot,
  type InviteRole,
  type Role,
} from '@tidynotebook/core';
import { actorOf, signUp, type TestAccount } from '../testing/accounts.ts';
import {
  newNote,
  refusalOf,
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
  valueOf(await startSnapshot(store, actor, workspaceId, { syncVersion: 2 }));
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
    ).map(({ fileId }) => fileId),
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
    'forbidden',
  );
  await assert.rejects(
    identities.workspace(actor, owner.workspaceId, (tx) => tx.destroy()),
  );
  assert.equal(await roleOf(owner, owner.workspaceId), 'owner');
});
