import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  importedFamilyOf,
  type InstallationTransaction,
  type Preferences,
  type RegistrationGround,
} from '@tidynotebook/core';
import pg from 'pg';
import {
  actorOf,
  addMember,
  signUp,
  type TestAccount,
} from '../../testing/accounts.ts';
import { openTestDatabase, type TestDatabase } from '../../testing/database.ts';
import {
  openIdentityStore,
  type IdentityStoreHandle,
} from '../identity-store.ts';

let database: TestDatabase;
let identities: IdentityStoreHandle;
let administrator: TestAccount;

before(async () => {
  database = await openTestDatabase();
  identities = openIdentityStore(database.appUrl);
  administrator = await signUp(database, 'root');
});
after(async () => {
  await identities.close();
  await database[Symbol.asyncDispose]();
});

const digestOf = (text: string) =>
  createHash('sha256').update(text).digest('hex');
const own = (account: TestAccount) =>
  actorOf(account, account.workspaceId, 'owner');
const administer = <T>(
  run: (tx: InstallationTransaction) => Promise<T>,
  as = administrator,
) => identities.installation(own(as), run);

async function openSession(authUserId: string): Promise<string> {
  const id = randomUUID();
  await database.admin.query(
    `insert into auth_session (id, token, user_id, expires_at)
     values ($1, $1, $2, now() + interval '1 day')`,
    [id, authUserId],
  );
  return id;
}

async function register(
  authUserId: string,
  ground: RegistrationGround,
): Promise<string | null> {
  await database.admin.query(
    `insert into auth_user (id, name, email, email_verified)
     values ($1, $1, $2, true) on conflict do nothing`,
    [authUserId, `${authUserId}@example.com`],
  );
  return identities.register({
    authUserId,
    ground,
    accountId: randomUUID(),
    workspaceId: randomUUID(),
    workspaceName: authUserId,
    newAccount: {
      limitBytes: 1_000_000n,
      standing: 'active',
      removeAfterSeconds: null,
    },
  });
}

void test('a disabled account loses each way to sign in', async () => {
  const account = await signUp(database, 'dana');
  const { accountId, workspaceId } = account;
  const session = await openSession('dana');
  await identities.account(own(account), (tx) =>
    tx.createApiKey({
      keyId: randomUUID(),
      name: 'Script',
      tokenDigest: digestOf('dana'),
      expiresInDays: 1,
      readOnly: false,
    }),
  );
  assert.equal(await identities.sessionAccount('dana'), accountId);
  assert.deepEqual(await identities.sessionStanding('dana'), {
    accountId,
    standing: 'active',
  });
  assert.deepEqual(await identities.noticeAccess(session, accountId), [
    workspaceId,
  ]);
  assert.equal(
    await identities.noticeAccess(session, administrator.accountId),
    null,
  );

  await assert.rejects(
    administer((tx) => tx.setState(accountId, 'disabled'), account),
    { code: '42501' },
  );
  await administer((tx) => tx.setState(accountId, 'disabled'));
  assert.equal(await identities.sessionAccount('dana'), null);
  assert.equal(await identities.sessionStanding('dana'), null);
  assert.equal(await identities.apiKeyIdentity(digestOf('dana')), null);
  assert.equal(await identities.noticeAccess(session, accountId), null);
  assert.equal(await identities.accountOf('dana'), accountId);

  // The old session does not come back with the account.
  await administer((tx) => tx.setState(accountId, 'enabled'));
  assert.equal(await identities.sessionAccount('dana'), accountId);
  assert.equal(await identities.noticeAccess(session, accountId), null);
});

void test('the notice stream of a locked account names no workspace', async () => {
  const account = await signUp(database, 'lena');
  const { accountId, workspaceId } = account;
  await addMember(database, administrator.workspaceId, account, 'editor');
  const session = await openSession('lena');
  const all = [workspaceId, administrator.workspaceId].sort();
  assert.deepEqual(await identities.noticeAccess(session, accountId), all);
  const stand = (standing: 'locked' | 'active') =>
    database.admin.query('update accounts set standing = $2 where id = $1', [
      accountId,
      standing,
    ]);
  await stand('locked');
  assert.deepEqual(await identities.noticeAccess(session, accountId), []);
  await stand('active');
  assert.deepEqual(await identities.noticeAccess(session, accountId), all);
});

void test('an account ends its own sessions only', async () => {
  const account = await signUp(database, 'sam');
  const [first, second, third] = [
    await openSession('sam'),
    await openSession('sam'),
    await openSession('sam'),
  ];
  const foreign = await openSession('root');
  await identities.account(own(account), async (tx) => {
    assert.equal(await tx.revokeSession(foreign), false);
    assert.equal(await tx.revokeSession(first), true);
    assert.equal(await tx.revokeOtherSessions(second), 1);
    assert.deepEqual(
      (await tx.sessions()).map(({ sessionId }) => sessionId),
      [second],
    );
  });
  assert.equal(await identities.noticeAccess(third, account.accountId), null);
  assert.deepEqual(
    await identities.noticeAccess(foreign, administrator.accountId),
    [administrator.workspaceId],
  );
});

void test('an API key signs in its own account until it is revoked', async () => {
  const account = await signUp(database, 'kim');
  const other = await signUp(database, 'lee');
  const keyId = randomUUID();
  const key = (id: string, tokenDigest: string) => ({
    keyId: id,
    name: 'Script',
    tokenDigest,
    expiresInDays: 1,
    readOnly: false,
  });
  const made = await identities.account(own(account), (tx) =>
    tx.createApiKey(key(keyId, digestOf('kim'))),
  );
  assert.equal(made?.keyId, keyId);
  assert.deepEqual(await identities.apiKeyIdentity(digestOf('kim')), {
    accountId: account.accountId,
    authUserId: 'kim',
    standing: 'active',
    email: account.email,
    name: 'kim',
    readOnly: false,
  });
  assert.equal(await identities.apiKeyIdentity(digestOf('unknown')), null);

  await identities.account(own(other), async (tx) => {
    assert.deepEqual(await tx.apiKeys(), []);
    assert.equal(await tx.revokeApiKey(keyId), false);
  });
  await identities.account(own(account), async (tx) => {
    for (let count = 1; count < 25; count += 1)
      assert.ok(await tx.createApiKey(key(randomUUID(), digestOf(`${count}`))));
    assert.equal(
      await tx.createApiKey(key(randomUUID(), digestOf('one too many'))),
      null,
    );
    assert.equal(await tx.revokeApiKey(keyId), true);
  });
  assert.equal(await identities.apiKeyIdentity(digestOf('kim')), null);

  await database.admin.query(
    `update api_keys set created_at = now() - interval '2 days',
       expires_at = now() - interval '1 second' where token_digest = $1`,
    [digestOf('1')],
  );
  assert.equal(await identities.apiKeyIdentity(digestOf('1')), null);
  assert.ok(await identities.apiKeyIdentity(digestOf('2')));
});

void test('a read-only key stays read-only, and an older server finds no account for it', async () => {
  const account = await signUp(database, 'rhea');
  const make = (name: string, readOnly: boolean) =>
    identities.account(own(account), (tx) =>
      tx.createApiKey({
        keyId: randomUUID(),
        name,
        tokenDigest: digestOf(name),
        expiresInDays: 1,
        readOnly,
      }),
    );
  assert.equal((await make('reads', true))?.readOnly, true);
  assert.equal((await make('changes', false))?.readOnly, false);
  const listed = await identities.account(own(account), (tx) => tx.apiKeys());
  assert.deepEqual(
    Object.fromEntries(listed.map(({ name, readOnly }) => [name, readOnly])),
    { reads: true, changes: false },
  );

  const older = new pg.Client({ connectionString: database.appUrl });
  await older.connect();
  try {
    for (const [name, readOnly] of [
      ['reads', true],
      ['changes', false],
    ] as const) {
      const identity = await identities.apiKeyIdentity(digestOf(name));
      assert.equal(identity?.accountId, account.accountId);
      assert.equal(identity.readOnly, readOnly);
      const { rows } = await older.query(
        'select account_id from notesapp_api_key_identity($1)',
        [digestOf(name)],
      );
      assert.deepEqual(
        rows,
        readOnly ? [] : [{ account_id: account.accountId }],
      );
    }
  } finally {
    await older.end();
  }
});

void test('an invitation makes one account for its own address', async () => {
  const invite = (name: string) => ({
    invitationId: randomUUID(),
    tokenDigest: digestOf(name),
    email: `${name}@example.com`,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    mailed: false,
  });
  const ground = (name: string) =>
    ({ kind: 'invitation', tokenDigest: digestOf(name) }) as const;
  const member = await signUp(database, 'mia');
  await administer((tx) => tx.setRegistrationPolicy('invitation'));
  assert.equal(await identities.registrationPolicy(), 'invitation');

  await assert.rejects(
    administer((tx) => tx.invite(invite('nils')), member),
    { code: '42501' },
  );
  const [nils, pia] = [invite('nils'), invite('pia')];
  await administer(async (tx) => {
    assert.equal((await tx.invite(nils))?.email, nils.email);
    assert.equal(await tx.invite(invite('mia')), null);
    assert.ok(await tx.invite(pia));
    assert.equal(await tx.revokeInvitation(pia.invitationId), true);
    assert.equal(await tx.revokeInvitation(pia.invitationId), false);
  });
  assert.equal(
    await identities.invitationAddress(digestOf('nils')),
    nils.email,
  );
  assert.equal(await identities.invitationAddress(digestOf('pia')), null);

  assert.equal(await register('nils', { kind: 'open' }), null);
  assert.equal(await register('nils', { kind: 'first-run' }), null);
  assert.equal(await register('pia', ground('pia')), null);
  assert.equal(await register('otto', ground('nils')), null);
  const accountId = await register('nils', ground('nils'));
  assert.ok(accountId);
  assert.equal(await identities.invitationAddress(digestOf('nils')), null);
  // A second registration of the same person answers the same account.
  assert.equal(await register('nils', ground('nils')), accountId);
});

void test('the memberships of an account hold its current roles', async () => {
  const owner = await signUp(database, 'vera');
  const member = await signUp(database, 'walt');
  await addMember(database, owner.workspaceId, member, 'viewer');
  const rolesOf = async () =>
    Object.fromEntries(
      (await identities.memberships(member.accountId)).map(
        ({ workspaceId, role }) => [workspaceId, role],
      ),
    );
  assert.deepEqual(await rolesOf(), {
    [member.workspaceId]: 'owner',
    [owner.workspaceId]: 'viewer',
  });
  await identities.workspace(
    actorOf(member, owner.workspaceId, 'viewer'),
    owner.workspaceId,
    async (tx) => assert.equal(await tx.role(), 'viewer'),
  );
  await assert.rejects(
    identities.workspace(
      actorOf(administrator, owner.workspaceId, 'owner'),
      owner.workspaceId,
      (tx) => tx.describe(),
    ),
    { name: 'WorkspaceUnavailableError' },
  );

  const versions = { termsVersion: '2', privacyVersion: '3' };
  await identities.account(own(member), async (tx) => {
    assert.equal(await tx.replaceConsent(null, versions), true);
    assert.equal(await tx.replaceConsent(null, versions), false);
    assert.equal(
      await tx.replaceConsent(
        { termsVersion: '1', privacyVersion: '3' },
        versions,
      ),
      false,
    );
  });
  const { consent } = await identities.accountAccess(member.accountId);
  assert.equal(consent?.termsVersion, '2');
  assert.equal((await identities.accountAccess(owner.accountId)).consent, null);
});

void test('the preferences hold a known time zone and an owned theme', async () => {
  const account = await signUp(database, 'theo');
  const themeId = randomUUID();
  const themeFamily = importedFamilyOf(themeId);
  const colours = { tokens: { ink: '#000000' }, syntax: {} };
  const saved = await identities.account(own(account), async (tx) => {
    await tx.lockSettings();
    await tx.addTheme({ themeId, name: 'Ink', light: colours, dark: null });
    const start = await tx.preferences();
    const zone = (timeZone: string): Preferences => ({
      ...start,
      themeFamily,
      tasks: { ...start.tasks, timeZone },
    });
    assert.equal(await tx.savePreferences(zone('Mars/Olympus')), false);
    assert.deepEqual(await tx.preferences(), start);
    assert.equal(await tx.savePreferences(zone('europe/berlin')), true);
    return tx.settings();
  });
  assert.equal(saved.themeFamily, themeFamily);
  assert.equal(saved.tasks.timeZone, 'Europe/Berlin');
  assert.deepEqual(saved.themes, [
    { themeId, name: 'Ink', light: colours, dark: null },
  ]);

  await identities.account(own(administrator), async (tx) => {
    assert.equal(await tx.removeTheme(themeId), false);
    assert.deepEqual((await tx.settings()).themes, []);
  });
  await identities.account(own(account), async (tx) => {
    assert.equal(await tx.removeTheme(themeId), true);
    const { settings, standing } = await tx.overview();
    assert.equal(settings.themeFamily, 'default');
    assert.equal(settings.tasks.timeZone, 'Europe/Berlin');
    assert.equal(standing.role, 'member');
  });
});

void test('an installation keeps an administrator', async () => {
  const { accountId } = administrator;
  for (const change of [
    (tx: InstallationTransaction) => tx.setRole(accountId, 'member'),
    (tx: InstallationTransaction) => tx.setState(accountId, 'disabled'),
    (tx: InstallationTransaction) => tx.remove(accountId),
  ])
    await assert.rejects(administer(change), { code: 'NA002' });
  // The refusal is an answer, and the transaction stays usable after it.
  await identities.operator(async (tx) => {
    assert.equal(await tx.remove(accountId), 'last_administrator');
    assert.equal(await tx.remove(randomUUID()), 'missing');
    assert.equal(await tx.findAccount(administrator.email), accountId);
  });
});

void test('a removed account closes its workspaces and leaves the shared ones', async () => {
  const owner = await signUp(database, 'rosa');
  const member = await signUp(database, 'ugo');
  await addMember(database, owner.workspaceId, member, 'editor');
  await addMember(database, member.workspaceId, owner, 'viewer');
  await openSession('rosa');

  await assert.rejects(
    administer((tx) => tx.remove(owner.accountId), member),
    { code: '42501' },
  );
  await administer((tx) => tx.remove(owner.accountId), owner);

  assert.equal(await identities.accountOf('rosa'), null);
  assert.equal(await identities.sessionAccount('rosa'), null);
  assert.deepEqual(await identities.memberships(owner.accountId), []);
  const left = await identities.memberships(member.accountId);
  assert.ok(left.some(({ workspaceId }) => workspaceId === member.workspaceId));
  assert.ok(!left.some(({ workspaceId }) => workspaceId === owner.workspaceId));
  const events = await identities.operator((tx) => tx.events(0, 1_000));
  assert.ok(
    events.some(
      ({ accountId, kind }) =>
        accountId === owner.accountId && kind === 'removed',
    ),
  );
});

void test('the operator writes the controls of the revision that it read', async () => {
  const { accountId, email } = await signUp(database, 'zoe');
  const removalAt = new Date(Date.now() - 1_000).toISOString();
  await identities.operator(async (tx) => {
    const account = await tx.account(accountId, '2030-01');
    assert.ok(account);
    assert.equal(account.email, email);
    const { controls } = account;
    const locked = { ...controls, standing: 'locked', removalAt } as const;
    const { revision } = controls;
    assert.equal(
      await tx.setControls(accountId, revision + 1, locked),
      'changed',
    );
    assert.equal(
      await tx.setControls(randomUUID(), revision, locked),
      'missing',
    );
    assert.equal(
      await tx.setControls(accountId, revision, {
        ...locked,
        removalAt: null,
      }),
      'written',
    );
    assert.equal(
      await tx.setControls(accountId, revision, controls),
      'changed',
    );
  });
  assert.equal((await identities.sessionStanding('zoe'))?.standing, 'locked');
  // The lock names no date, so the removal is not due.
  assert.equal(await identities.removeDueAccount(accountId), false);
  assert.equal(await identities.accountOf('zoe'), accountId);
});

void test('a handoff opens the account of its digest one time', async () => {
  const account = await signUp(database, 'hana');
  await identities.account(own(account), (tx) =>
    tx.openHandoff(digestOf('handoff')),
  );
  await identities.operator(async (tx) => {
    assert.deepEqual(await tx.redeemHandoff(digestOf('handoff')), {
      accountId: account.accountId,
      email: account.email,
    });
    assert.equal(await tx.redeemHandoff(digestOf('handoff')), null);
  });
});

void test('a pending identity goes away and a challenge counts one time', async () => {
  await database.admin.query(
    `insert into auth_user (id, name, email, email_verified, created_at)
     values ('late', 'late', 'late@example.com', false, now() - interval '2 days'),
            ('fresh', 'fresh', 'fresh@example.com', false, now())`,
  );
  const yesterday = new Date(Date.now() - 86_400_000);
  assert.equal(await identities.removePendingIdentities(yesterday), 1);
  const { rows } = await database.admin.query(
    "select id from auth_user where id in ('late', 'fresh')",
  );
  assert.deepEqual(rows, [{ id: 'fresh' }]);

  const digest = digestOf('challenge');
  assert.equal(await identities.useChallenge(digest, yesterday), true);
  assert.equal(await identities.useChallenge(digest, yesterday), false);
  assert.equal(await identities.pruneChallenges(new Date()), 1);
  assert.equal(await identities.useChallenge(digest, yesterday), true);
});
