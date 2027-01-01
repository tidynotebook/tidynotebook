import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  readWorkspaceAccess,
  remakeWorkspace,
  runWorkspaceErasure,
} from '@tidynotebook/core';
import {
  actorOf,
  addMember,
  signUp,
  type TestAccount,
} from '../../testing/accounts.ts';
import { refusalOf, rowsOf, valueOf } from '../../testing/content.ts';
import { openTestDatabase, type TestDatabase } from '../../testing/database.ts';
import {
  openIdentityStore,
  type IdentityStoreHandle,
} from '../identity-store.ts';

let database: TestDatabase;
let identities: IdentityStoreHandle;

before(async () => {
  database = await openTestDatabase();
  identities = openIdentityStore(database.appUrl);
});
after(async () => {
  await identities.close();
  await database[Symbol.asyncDispose]();
});

const actor = (account: TestAccount) =>
  actorOf(account, account.workspaceId, 'owner');

const remake = (account: TestAccount, workspaceId: string, name = 'Plans') =>
  remakeWorkspace(identities, actor(account), { workspaceId, name });

const accessOf = (account: TestAccount, workspaceId: string) =>
  readWorkspaceAccess(identities, actor(account), workspaceId);

async function ownerNameFor(account: TestAccount, workspaceId: string) {
  const { workspaces } = valueOf(
    await listWorkspaces(identities, actor(account)),
  );
  return workspaces.find((listed) => listed.workspaceId === workspaceId)
    ?.ownerName;
}

async function workspaceOf(owner: TestAccount): Promise<string> {
  const workspaceId = randomUUID();
  valueOf(
    await createWorkspace(identities, actor(owner), {
      workspaceId,
      name: 'Shared',
    }),
  );
  return workspaceId;
}

const remove = async (owner: TestAccount, workspaceId: string) =>
  valueOf(
    await deleteWorkspace(
      identities,
      actorOf(owner, workspaceId, 'owner'),
      workspaceId,
    ),
  );

const erase = () =>
  runWorkspaceErasure(identities, {
    queue: () => undefined,
    overdue: () => undefined,
    failed: (errorClass) => assert.fail(errorClass),
  });

void test('a lost workspace is made once, with its identifier', async () => {
  const owner = await signUp(database, 'ada');
  const workspaceId = randomUUID();
  const answers = (
    await Promise.all([
      remake(owner, workspaceId, 'First'),
      remake(owner, workspaceId, 'Second'),
    ])
  ).map(valueOf);

  assert.equal(answers.filter(({ made }) => made).length, 1);
  const name = answers.find(({ made }) => made)?.workspace.name;
  for (const { workspace } of answers)
    assert.deepEqual(workspace, {
      workspaceId,
      name,
      role: 'owner',
      personal: false,
    });
  const { workspaces } = valueOf(
    await listWorkspaces(identities, actor(owner)),
  );
  assert.equal(
    workspaces.find((listed) => listed.workspaceId === workspaceId)
      ?.ownerAccountId,
    owner.accountId,
  );
  assert.equal(await accessOf(owner, workspaceId), 'member');
});

void test('a workspace that its owner deleted does not come back', async () => {
  const owner = await signUp(database, 'bea');
  const member = await signUp(database, 'cleo');
  const workspaceId = await workspaceOf(owner);
  await addMember(database, workspaceId, member, 'editor');
  assert.equal(await ownerNameFor(member, workspaceId), 'bea');
  assert.equal(await ownerNameFor(owner, workspaceId), undefined);
  await remove(owner, workspaceId);
  assert.equal(await ownerNameFor(member, workspaceId), undefined);

  const check = async () => {
    assert.equal(
      refusalOf(await remake(owner, workspaceId)),
      'workspace_deleted',
    );
    assert.equal(
      refusalOf(await remake(member, workspaceId)),
      'workspace_id_taken',
    );
    assert.equal(await accessOf(owner, workspaceId), 'deleted');
  };
  await check();
  assert.equal(await accessOf(member, workspaceId), 'deleted');
  assert.equal(await erase(), 'completed');
  assert.equal((await rowsOf(database, workspaceId))['memberships'], 0);
  await check();
  assert.equal(await accessOf(member, workspaceId), 'removed');
});

void test('the identifier of a workspace of others is refused and not told', async () => {
  const owner = await signUp(database, 'dora');
  const stranger = await signUp(database, 'eli');
  const member = await signUp(database, 'fay');
  const workspaceId = await workspaceOf(owner);
  await addMember(database, workspaceId, member, 'admin');

  for (const account of [stranger, member])
    assert.equal(
      refusalOf(await remake(account, workspaceId)),
      'workspace_id_taken',
    );
  assert.equal(await accessOf(stranger, workspaceId), 'unknown');
  assert.equal(await accessOf(stranger, randomUUID()), 'unknown');
  assert.equal(await accessOf(member, workspaceId), 'member');

  await remove(owner, workspaceId);
  assert.equal(await accessOf(stranger, workspaceId), 'unknown');
});

void test('a removed member learns the removal until it joins again', async () => {
  const owner = await signUp(database, 'gus');
  const member = await signUp(database, 'hana');
  const workspaceId = await workspaceOf(owner);
  await addMember(database, workspaceId, member, 'editor');
  const removed = await identities.collaboration(
    actorOf(owner, workspaceId, 'owner'),
    workspaceId,
    (tx) => tx.changeMember(member.accountId, null, false),
  );
  assert.equal(removed, 'ok');
  assert.equal(await accessOf(member, workspaceId), 'removed');
  assert.equal(await accessOf(owner, workspaceId), 'member');
  await addMember(database, workspaceId, member, 'viewer');
  assert.equal(await accessOf(member, workspaceId), 'member');
});

void test('an identifier with stored objects that wait for removal is refused', async () => {
  const owner = await signUp(database, 'ines');
  const workspaceId = randomUUID();
  await database.admin.query(
    'insert into archive_multipart_scans (scope) values ($1)',
    [workspaceId],
  );
  assert.equal(
    refusalOf(await remake(owner, workspaceId)),
    'workspace_id_taken',
  );
});

void test('the limits of a new workspace apply', async () => {
  const owner = await signUp(database, 'jo');
  const { admin } = database;
  await admin.query(
    `update accounts set plan_limits = '{"ownedWorkspaces": 1}' where id = $1`,
    [owner.accountId],
  );
  const workspaceId = randomUUID();
  await assert.rejects(remake(owner, workspaceId));
  assert.equal(await accessOf(owner, workspaceId), 'unknown');
  await admin.query('update accounts set plan_limits = null where id = $1', [
    owner.accountId,
  ]);
  assert.equal(valueOf(await remake(owner, workspaceId)).made, true);
});

void test('an identifier that the server reserves is refused', async () => {
  const owner = await signUp(database, 'kim');
  const reserved = '5e1f7c3a-91d2-4b6e-8a47-00011d1de417';
  assert.equal(refusalOf(await remake(owner, reserved)), 'workspace_id_taken');
  assert.equal(await accessOf(owner, reserved), 'unknown');
});

void test('an account that was removed gets no workspace', async () => {
  const owner = await signUp(database, 'lea');
  await database.admin.query(
    'update accounts set removed_at = now() where id = $1',
    [owner.accountId],
  );
  await assert.rejects(workspaceOf(owner));
  await assert.rejects(remake(owner, randomUUID()));
});
