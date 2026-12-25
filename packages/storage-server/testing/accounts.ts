import { randomUUID } from 'node:crypto';
import {
  actionsForRole,
  verifyActor,
  type Actor,
  type Role,
} from '@tidynotebook/core';
import { openIdentityStore } from '../src/identity-store.ts';
import type { TestDatabase } from './database.ts';

export type TestAccount = {
  readonly accountId: string;
  readonly email: string;
  /** The personal workspace, which this account owns. */
  readonly workspaceId: string;
};

/**
 * Makes one account through the registration of the store. The first account
 * of an installation is its administrator.
 */
export async function signUp(
  { admin, appUrl }: TestDatabase,
  name: string,
): Promise<TestAccount> {
  const email = `${name}@example.com`;
  const accountId = randomUUID();
  const workspaceId = randomUUID();
  await admin.query(
    `insert into auth_user (id, name, email, email_verified)
     values ($1, $1, $2, true)`,
    [name, email],
  );
  await admin.query(
    "update installation_settings set registration_policy = 'open'",
  );
  const { rows } = await admin.query('select from accounts limit 1');
  const identities = openIdentityStore(appUrl, { poolSize: 1 });
  try {
    const registered = await identities.register({
      authUserId: name,
      ground: { kind: rows.length === 0 ? 'first-run' : 'open' },
      accountId,
      workspaceId,
      workspaceName: name,
      newAccount: {
        limitBytes: 100_000_000n,
        standing: 'active',
        removeAfterSeconds: null,
      },
    });
    if (registered !== accountId)
      throw new Error(`The account ${name} was not registered.`);
  } finally {
    await identities.close();
  }
  return { accountId, email, workspaceId };
}

/** The actor of a browser session that holds one role in one workspace. */
export function actorOf(
  { accountId }: TestAccount,
  workspaceId: string,
  role: Role,
): Actor {
  const actor = verifyActor(
    accountId,
    [{ workspaceId, actions: actionsForRole(role) }],
    { actsAs: 'person' },
  );
  if (!actor.ok) throw new Error('The test actor was refused.');
  return actor.value;
}

/** Adds an account to the workspace of another account. */
export async function addMember(
  { admin }: TestDatabase,
  workspaceId: string,
  { accountId }: TestAccount,
  role: Exclude<Role, 'owner'>,
): Promise<void> {
  await admin.query(
    `insert into memberships (workspace_id, account_id, role, color_slot)
     select $1, $2, $3, count(*) from memberships where workspace_id = $1`,
    [workspaceId, accountId, role],
  );
}

/** Gives an app access to the notes of an account, and gives its grant. */
export async function connectApp(
  { admin }: TestDatabase,
  { accountId }: Pick<TestAccount, 'accountId'>,
  name: string,
): Promise<string> {
  const grantId = randomUUID();
  await admin.query(
    `insert into auth_oauth_client (id, client_id, name, redirect_uris, scopes, created_at)
     values (gen_random_uuid(), $1, $2, '{}', '{notes:write}', now())`,
    [`client-${grantId}`, name],
  );
  await admin.query(
    `insert into auth_oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
     select $2, 'client-' || $2, auth_user_id, '{notes:read,notes:write}', now(), now()
     from account_identities where account_id = $1`,
    [accountId, grantId],
  );
  return grantId;
}
