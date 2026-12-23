/** Identity persistence and request transactions for the OAuth provider. */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import {
  OperationalError,
  maxUnconnectedOAuthClients,
  oauthGrantCountAllowed,
  type ControlStanding,
} from '@tidynotebook/core';
import { setQueryWorkload } from './pool.ts';
import { databaseWorkloads } from './database-workloads.ts';
import { operational } from './workspace-store/errors.ts';

export const oauthLockTimeoutMs = databaseWorkloads.oauth.lockTimeoutMs;
export const oauthStatementTimeoutMs =
  databaseWorkloads.oauth.statementTimeoutMs;

type OAuthResourcePolicy = {
  readonly identifier: string;
  readonly name: string;
  readonly accessTokenTtl: number;
  readonly refreshTokenTtl: number;
  readonly allowedScopes: readonly string[];
};

/** Applies the configured policy and preserves the identity of an existing resource. */
export async function seedOAuthResource(
  pool: pg.Pool,
  policy: OAuthResourcePolicy,
): Promise<void> {
  await pool.query(
    `insert into auth_oauth_resource
      (id, identifier, name, access_token_ttl, refresh_token_ttl, allowed_scopes,
        created_at, updated_at)
     values ($1, $2, $3, $4, $5, $6, now(), now())
     on conflict (identifier) do update set
       name = excluded.name,
       access_token_ttl = excluded.access_token_ttl,
       refresh_token_ttl = excluded.refresh_token_ttl,
       allowed_scopes = excluded.allowed_scopes,
       signing_algorithm = null,
       signing_key_id = null,
       custom_claims = null,
       dpop_bound_access_tokens_required = false,
       disabled = false,
       policy_version = 1,
       metadata = null,
       updated_at = excluded.updated_at`,
    [
      randomUUID(),
      policy.identifier,
      policy.name,
      policy.accessTokenTtl,
      policy.refreshTokenTtl,
      policy.allowedScopes,
    ],
  );
}

/** A consent refusal uses one fixed marker through a wrapped driver fault. */
export function isOAuthGrantLimit(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 8; depth += 1) {
    if (current === null || typeof current !== 'object') return false;
    if (
      'code' in current &&
      current.code === 'P0001' &&
      'message' in current &&
      current.message === 'oauth_grant_limit'
    )
      return true;
    if (!('cause' in current)) return false;
    current = current.cause;
  }
  return false;
}

/** The consent transaction holds the pair before it checks room. */
export async function oauthGrantRoom(
  client: pg.PoolClient,
  clientId: string,
  userId: string,
): Promise<boolean> {
  const rows = await client.query(
    `select count(*)::int as count, coalesce(bool_or(client_id = $1), false) as existing
      from auth_oauth_consent where user_id = $2 /* not null: count, existing */`,
    [clientId, userId],
  );
  const row = rows.rows[0];
  return row !== undefined && oauthGrantCountAllowed(row.count, row.existing);
}

/**
 * Whether the person already gave this client consent, and the redirect
 * addresses that the client registered. The consent transaction reads it
 * under its lock, so two approvals of one new pair see one new pair.
 */
export async function oauthConsentFacts(
  client: pg.PoolClient,
  clientId: string,
  userId: string,
): Promise<{
  readonly existing: boolean;
  readonly redirectUris: readonly string[];
}> {
  const rows = await client.query(
    `select exists(select 1 from auth_oauth_consent where client_id = $1 and user_id = $2) as existing,
      (select redirect_uris from auth_oauth_client where client_id = $1) as redirect_uris /* not null: redirect_uris[] */`,
    [clientId, userId],
  );
  const row = rows.rows[0];
  return {
    existing: row?.existing === true,
    redirectUris: row?.redirect_uris ?? [],
  };
}

/** Whether the stored client can ask for a scope. An unknown client cannot. */
export async function oauthClientAllowsScope(
  pool: pg.Pool,
  clientId: string,
  scope: string,
): Promise<boolean> {
  const rows = await pool.query(
    `select exists(select 1 from auth_oauth_client
      where client_id = $1 and (scopes is null or $2::text = any(scopes))) as allowed`,
    [clientId, scope],
  );
  return rows.rows[0]?.allowed === true;
}

/** Consent uses stored client metadata. It never fetches a missing client. */
export async function oauthConsentClientExists(
  client: pg.PoolClient,
  clientId: string,
): Promise<boolean> {
  const rows = await client.query(
    'select exists(select 1 from auth_oauth_client where client_id=$1) as present',
    [clientId],
  );
  return rows.rows[0]?.present === true;
}

export type OAuthTokenLocator = {
  readonly digest: string;
  readonly kind: 'authorization_code' | 'token';
  readonly hint?: string;
};
export type OAuthPair = {
  readonly client_id: string;
  readonly user_id: string;
};

/** A missing credential still goes through the provider's client and grant checks. */
export async function oauthStoredResourceMatches(
  client: pg.PoolClient,
  digest: string,
  authorizationCode: boolean,
  resource: string,
): Promise<boolean> {
  const rows = await client.query<{ matches: boolean | null }>(
    authorizationCode
      ? `select coalesce(payload->'resource', payload->'query'->'resource')
          in (to_jsonb($2::text), jsonb_build_array($2::text)) as matches
        from (select case when value is json object then value::jsonb end as payload
          from auth_verification where identifier = $1) as verification
        where payload->>'type' = 'authorization_code'`
      : `select resources = array[$2::text] as matches
        from auth_oauth_refresh_token where token = $1`,
    [digest, resource],
  );
  return rows.rows.every((row) => row.matches === true);
}

/** Finds a pair without granting access. The request reads it again under its lock. */
async function tokenPair(
  client: pg.Pool | pg.PoolClient,
  locator: OAuthTokenLocator,
): Promise<OAuthPair | null> {
  if (locator.kind === 'authorization_code') {
    const rows = await client.query(
      `select (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->'query'->>'client_id' as client_id,
      (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'userId' as user_id from auth_verification
      where identifier = $1 and value like '{%' and (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'type' = 'authorization_code'
      union all select client_id, user_id from auth_oauth_access_token where authorization_code_id = $1
      union all select client_id, user_id from auth_oauth_refresh_token where authorization_code_id = $1 limit 1 /* not null: client_id, user_id */`,
      [locator.digest],
    );
    return rows.rows[0] ?? null;
  }
  const first =
    locator.hint === 'access_token'
      ? 'auth_oauth_access_token'
      : 'auth_oauth_refresh_token';
  const second =
    locator.hint === 'access_token'
      ? 'auth_oauth_refresh_token'
      : 'auth_oauth_access_token';
  const rows = await client.query<OAuthPair>(
    `select client_id, user_id from ${first} where token = $1
    union all select client_id, user_id from ${second} where token = $1 limit 1`,
    [locator.digest],
  );
  return rows.rows[0] ?? null;
}

/**
 * A refusal returns normally and commits. A fault rolls back the whole request.
 * `refuse` reads the pair of the credential, and an answer from it ends the
 * request before the locks.
 */
export async function oauthRequestTransaction<T>(
  pool: pg.Pool,
  locator: OAuthTokenLocator | null,
  refuse: (pair: OAuthPair | null) => Promise<T | null>,
  run: (client: pg.PoolClient, accountAllowed: boolean) => Promise<T>,
  commitWhen: (value: T) => boolean = () => true,
): Promise<T> {
  const pair = locator === null ? null : await tokenPair(pool, locator);
  const refused = await refuse(pair);
  if (refused !== null) return refused;
  return oauthPairTransaction(pool, pair, locator, run, commitWhen);
}

/** The verified session selects the account. The provider still verifies its query. */
export function oauthConsentTransaction<T>(
  pool: pg.Pool,
  clientId: string,
  userId: string,
  run: (client: pg.PoolClient) => Promise<T>,
  accepted: (value: T) => boolean,
): Promise<T> {
  return oauthPairTransaction(
    pool,
    { client_id: clientId, user_id: userId },
    null,
    (client) => run(client),
    () => true,
    (value) => !accepted(value),
    'oauthConsentLock',
  );
}

async function oauthPairTransaction<T>(
  pool: pg.Pool,
  pair: OAuthPair | null,
  locator: OAuthTokenLocator | null,
  run: (client: pg.PoolClient, accountAllowed: boolean) => Promise<T>,
  commitWhen: (value: T) => boolean,
  rollbackWhen: (value: T) => boolean = () => false,
  lockWorkload: 'oauth' | 'oauthConsentLock' = 'oauth',
): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('begin');
    await setQueryWorkload(client, lockWorkload);
    let allowed = true;
    if (pair !== null) {
      await client.query('select notesapp_oauth_lock_pair($1, $2)', [
        pair.client_id,
        pair.user_id,
      ]);
      // Other consent requests can wait for the holder's database statement.
      // Keep the shorter lock bound for database work after the pair is held.
      if (lockWorkload !== 'oauth') await setQueryWorkload(client, 'oauth');
      const current =
        locator === null ? pair : await tokenPair(client, locator);
      const active = await client.query(
        'select notesapp_oauth_grant_allowed($1,$2) as allowed',
        [pair.client_id, pair.user_id],
      );
      allowed = current !== null && active.rows[0]?.allowed === true;
    }
    const value = await run(client, allowed);
    // A driver failure caught by the library must still abort this request.
    await client.query('select 1');
    if (!commitWhen(value))
      throw new OperationalError(
        'unexpected',
        'The OAuth protocol request failed.',
      );
    await client.query(rollbackWhen(value) ? 'rollback' : 'commit');
    return value;
  } catch (error) {
    const failure = operational(error);
    await client.query('rollback').catch(() => {
      discard = true;
    });
    throw failure.kind === 'unexpected' ? error : failure;
  } finally {
    client.release(discard);
  }
}

/**
 * Whether one more unconnected client has room. A pre-fetch check is advisory.
 * The insert trigger enforces the same bound.
 */
export async function oauthClientRoom(
  pool: pg.Pool,
  clientId?: string,
): Promise<boolean> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('begin');
    await setQueryWorkload(client, 'oauth');
    await client.query(
      "select pg_advisory_xact_lock(hashtext('notesapp:oauth-client-bound')::bigint)",
    );
    const rows = await client.query(
      `select (select count(*)::int from auth_oauth_client c where not exists (
          select 1 from auth_oauth_consent g where g.client_id = c.client_id)) as count,
        exists(select 1 from auth_oauth_client where client_id = $1) as existing`,
      [clientId ?? null],
    );
    await client.query('commit');
    return (
      rows.rows[0]?.existing === true ||
      (rows.rows[0]?.count ?? maxUnconnectedOAuthClients) <
        maxUnconnectedOAuthClients
    );
  } catch (error) {
    const failure = operational(error);
    await client.query('rollback').catch(() => {
      discard = true;
    });
    throw failure.kind === 'unexpected' ? error : failure;
  } finally {
    client.release(discard);
  }
}

/**
 * One process runs the client sweep for each UTC day, under a transaction lock.
 * A client that can still refresh a connection stays, also when nobody uses it.
 */
export async function expireOAuthClients(
  pool: pg.Pool,
  at: Date = new Date(),
): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await setQueryWorkload(client, 'oauth');
    const lock = await client.query(
      "select pg_try_advisory_xact_lock(hashtext('notesapp:oauth-client-expiry')::bigint) as held",
    );
    if (lock.rows[0]?.held !== true) {
      await client.query('commit');
      return 0;
    }
    const claim = await client.query(
      "select notesapp_claim_daily_run('oauth-clients', $1::date) as claimed",
      [at.toISOString().slice(0, 10)],
    );
    if (claim.rows[0]?.claimed !== true) {
      await client.query('commit');
      return 0;
    }
    const stale = await client.query(
      `select client_id from auth_oauth_client c
      where coalesce(last_used_at, created_at) < $1::timestamptz - interval '30 days'
        and not exists (select 1 from auth_oauth_refresh_token r
          where r.client_id = c.client_id and r.revoked is null and r.expires_at > $1::timestamptz)
      order by client_id`,
      [at],
    );
    // Read the accounts before the pairs. No new token can pass these locks.
    const users = await client.query(
      `select distinct t.user_id, notesapp_oauth_account(t.user_id) as account_id
      from (select client_id, user_id from auth_oauth_access_token union select client_id, user_id from auth_oauth_refresh_token
        union select client_id, user_id from auth_oauth_consent) t where client_id = any($1::text[]) order by account_id`,
      [stale.rows.map((row) => row.client_id)],
    );
    for (const user of users.rows)
      await client.query('select notesapp_lock_account($1::uuid)', [
        user.account_id,
      ]);
    let removed = 0;
    for (const row of stale.rows) {
      for (const user of users.rows)
        await client.query('select notesapp_oauth_lock_pair($1,$2)', [
          row.client_id,
          user.user_id,
        ]);
      // A token that won the account lock can have used this client in the meantime.
      const current = await client.query(
        `select coalesce(last_used_at, created_at) < $2::timestamptz - interval '30 days'
          and not exists (select 1 from auth_oauth_refresh_token r
            where r.client_id = c.client_id and r.revoked is null and r.expires_at > $2::timestamptz) as stale
        from auth_oauth_client c where client_id = $1`,
        [row.client_id, at],
      );
      if (current.rows[0]?.stale !== true) continue;
      await client.query(
        'delete from auth_oauth_access_token where client_id = $1',
        [row.client_id],
      );
      await client.query(
        'delete from auth_oauth_refresh_token where client_id = $1',
        [row.client_id],
      );
      await client.query(
        'delete from auth_oauth_consent where client_id = $1',
        [row.client_id],
      );
      await client.query(
        "delete from auth_verification where value like '{%' and (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->>'type' = 'authorization_code' and (CASE WHEN value IS JSON OBJECT THEN value::jsonb END)->'query'->>'client_id' = $1",
        [row.client_id],
      );
      await client.query('delete from auth_oauth_client where client_id = $1', [
        row.client_id,
      ]);
      removed += 1;
    }
    await client.query('commit');
    return removed;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

export type OAuthTokenIdentity = {
  readonly accountId: string;
  readonly authUserId: string;
  readonly standing: ControlStanding;
  readonly grantId: string;
  readonly scopes: readonly string[];
};

/** The only runtime read of the OAuth identity tables. */
export async function resolveOAuthToken(
  pool: pg.Pool,
  digest: string,
  resource: string,
): Promise<OAuthTokenIdentity | null> {
  const rows = await pool.query(
    'select * from notesapp_oauth_token_identity($1,$2) /* not null: account_id, auth_user_id, standing, grant_id, scopes, scopes[] */',
    [digest, resource],
  );
  const row = rows.rows[0];
  if (row === undefined) return null;
  if (row.standing !== 'active' && row.standing !== 'locked')
    throw new Error('The OAuth identity has an unknown standing.');
  return {
    accountId: row.account_id,
    authUserId: row.auth_user_id,
    standing: row.standing,
    grantId: row.grant_id,
    scopes: row.scopes,
  };
}

/**
 * One more use of a refresh token that a refresh already replaced:
 *
 * - `repeat`: the first answer is still stored, and the provider gives it again.
 * - `unreceived`: nobody used the tokens of that answer, so it was lost.
 * - `reuse`: somebody used them, so two parties hold the connection.
 */
export type OAuthRepeatedRefresh = OAuthPair & {
  readonly kind: 'repeat' | 'unreceived' | 'reuse';
  readonly id: string;
  readonly rotated_at: Date;
};

/**
 * The provider checks the end of the repeat time again with a later clock.
 * This margin keeps a request at the end from passing here and failing there.
 */
const repeatMarginSeconds = 5;

/** Reads the state of a replaced token under the request lock. */
export async function oauthRepeatedRefresh(
  client: pg.PoolClient,
  digest: string,
  at: Date = new Date(),
): Promise<OAuthRepeatedRefresh | null> {
  const rows = await client.query(
    `select r.id, r.client_id, r.user_id, r.rotated_at,
      coalesce(r.rotation_replay_response is not null
        and r.rotation_replay_expires_at > $2::timestamptz + make_interval(secs => $3), false) as repeats,
      coalesce((select bool_and(s.used_at is null and s.revoked is null)
        from auth_oauth_refresh_token s
        where s.client_id = r.client_id and s.user_id = r.user_id and s.id <> r.id
          and s.authorization_code_id = r.authorization_code_id
          and s.created_at >= r.rotated_at), false) as unreceived
    from auth_oauth_refresh_token r where r.token = $1 and r.revoked is not null
      and r.rotated_at is not null and r.expires_at > $2::timestamptz /* not null: rotated_at, repeats, unreceived */`,
    [digest, at, repeatMarginSeconds],
  );
  const row = rows.rows[0];
  if (row === undefined) return null;
  return {
    kind: row.repeats ? 'repeat' : row.unreceived ? 'unreceived' : 'reuse',
    id: row.id,
    client_id: row.client_id,
    user_id: row.user_id,
    rotated_at: row.rotated_at,
  };
}

/**
 * Takes back a refresh whose answer nobody received, and runs the request with
 * the old token. The tokens of the lost answer end. They count as replaced, so
 * a later use of them still shows two holders. A refusal takes nothing back.
 */
export async function oauthRestartRefresh<T>(
  client: pg.PoolClient,
  replaced: OAuthRepeatedRefresh,
  run: () => Promise<T>,
  accepted: (value: T) => boolean,
  at: Date = new Date(),
): Promise<T> {
  await client.query('savepoint oauth_unreceived_refresh');
  const lost = await client.query(
    `update auth_oauth_refresh_token s
      set revoked = date_trunc('second', $2::timestamptz), rotated_at = date_trunc('second', $2::timestamptz)
    from auth_oauth_refresh_token r
    where r.id = $1 and s.client_id = r.client_id and s.user_id = r.user_id and s.id <> r.id
      and s.authorization_code_id = r.authorization_code_id and s.created_at >= r.rotated_at
    returning s.id`,
    [replaced.id, at],
  );
  await client.query(
    'delete from auth_oauth_access_token where refresh_id = any($1::text[])',
    [lost.rows.map((row) => row.id)],
  );
  await client.query(
    `update auth_oauth_refresh_token set revoked = null, rotated_at = null,
      rotation_replay_response = null, rotation_replay_expires_at = null where id = $1`,
    [replaced.id],
  );
  const value = await run();
  if (!accepted(value))
    await client.query('rollback to savepoint oauth_unreceived_refresh');
  await client.query('release savepoint oauth_unreceived_refresh');
  return value;
}

/** Deletes each stored answer of a refresh that nobody can ask for again. */
export async function clearOAuthRepeats(
  pool: pg.Pool,
  at: Date = new Date(),
): Promise<void> {
  const pairs = await pool.query(
    `select distinct client_id, user_id from auth_oauth_refresh_token
    where rotation_replay_response is not null and rotation_replay_expires_at <= $1`,
    [at],
  );
  for (const pair of pairs.rows)
    await oauthPairTransaction(
      pool,
      pair,
      null,
      (client) =>
        client.query(
          `update auth_oauth_refresh_token set rotation_replay_response = null
          where client_id = $1 and user_id = $2
            and rotation_replay_response is not null and rotation_replay_expires_at <= $3`,
          [pair.client_id, pair.user_id, at],
        ),
      () => true,
    );
}

/** The provider authenticates an ordinary revocation, but none of its writes persist. */
export async function oauthRefreshRequest<T>(
  client: pg.PoolClient,
  digest: string,
  run: () => Promise<T>,
): Promise<T> {
  const rows = await client.query(
    `select id from auth_oauth_refresh_token
    where token = $1 and revoked is not null and rotated_at is null`,
    [digest],
  );
  if (rows.rows.length === 0) return run();
  // The account and pair locks were taken before this savepoint, so they stay held.
  await client.query('savepoint oauth_ordinary_revocation');
  const answer = await run();
  await client.query('rollback to savepoint oauth_ordinary_revocation');
  await client.query('release savepoint oauth_ordinary_revocation');
  return answer;
}

/** The consent delete trigger revokes the complete pair, including pending codes. */
export async function revokeOAuthReplay(
  client: pg.PoolClient,
  pair: OAuthPair,
): Promise<void> {
  await client.query(
    'delete from auth_oauth_consent where client_id = $1 and user_id = $2',
    [pair.client_id, pair.user_id],
  );
}

/**
 * Revokes one credential. The request already holds the stored pair lock. A
 * client that lost the answer of a refresh knows only the old token, so the
 * tokens that nobody received end with it.
 */
export async function revokeOAuthToken(
  client: pg.PoolClient,
  digest: string,
  authenticatedClient: string,
): Promise<void> {
  await client.query(
    'delete from auth_oauth_access_token where token=$1 and client_id=$2',
    [digest, authenticatedClient],
  );
  const refresh = await client.query(
    'update auth_oauth_refresh_token set revoked=clock_timestamp() where token=$1 and client_id=$2 and revoked is null returning id',
    [digest, authenticatedClient],
  );
  const unreceived = await client.query(
    `update auth_oauth_refresh_token s set revoked = clock_timestamp()
    from auth_oauth_refresh_token r
    where r.token = $1 and r.client_id = $2 and r.rotated_at is not null
      and s.client_id = r.client_id and s.user_id = r.user_id and s.id <> r.id
      and s.authorization_code_id = r.authorization_code_id and s.created_at >= r.rotated_at
      and s.revoked is null and s.used_at is null
    returning s.id`,
    [digest, authenticatedClient],
  );
  await client.query(
    `update auth_oauth_refresh_token
      set rotation_replay_response = null, rotation_replay_expires_at = null
    where token = $1 and client_id = $2 and rotation_replay_response is not null`,
    [digest, authenticatedClient],
  );
  for (const row of [...refresh.rows, ...unreceived.rows])
    await client.query(
      'delete from auth_oauth_access_token where refresh_id=$1',
      [row.id],
    );
}
