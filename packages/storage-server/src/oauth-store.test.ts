import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import {
  maxUnconnectedOAuthClients,
  oauthRefreshRepeatSeconds,
} from '@tidynotebook/core';
import type pg from 'pg';
import { signUp } from '../testing/accounts.ts';
import { openTestDatabase, type TestDatabase } from '../testing/database.ts';
import {
  clearOAuthRepeats,
  expireOAuthClients,
  isOAuthGrantLimit,
  oauthClientAllowsScope,
  oauthClientRoom,
  oauthRepeatedRefresh,
  oauthRequestTransaction,
  oauthRestartRefresh,
  resolveOAuthToken,
  revokeOAuthReplay,
  revokeOAuthToken,
  type OAuthRepeatedRefresh,
} from './oauth-store.ts';
import { openPool } from './pool.ts';

let database: TestDatabase;
let auth: pg.Pool;
let app: pg.Pool;

before(async () => {
  database = await openTestDatabase();
  auth = openPool({ connectionString: database.authUrl, max: 2 });
  app = openPool({ connectionString: database.appUrl, max: 1 });
  await signUp(database, 'ann');
});
after(async () => {
  await auth.end();
  await app.end();
  await database[Symbol.asyncDispose]();
});

const resource = 'https://mcp.example/mcp';
const minuteMs = 60 * 1000;
const hourMs = 60 * minuteMs;
const dayMs = 24 * hourMs;

/** Writes a past state. The guards of the tables accept only a request. */
async function seed(text: string, values: readonly unknown[]): Promise<void> {
  const client = await database.admin.connect();
  try {
    await client.query('begin');
    await client.query('set local session_replication_role = replica');
    await client.query(text, [...values]);
    await client.query('commit');
  } finally {
    client.release();
  }
}

/** A client that `ann` connected, with one refresh token. */
async function connect(createdAt = new Date(Date.now() - dayMs)) {
  const clientId = randomUUID();
  const token = randomUUID().replaceAll('-', '').padEnd(64, '0');
  await seed(
    `insert into auth_oauth_client (id, client_id, redirect_uris, scopes, created_at)
    values ($1, $1, '{}', '{notes:read,offline_access}', $2)`,
    [clientId, createdAt],
  );
  await seed(
    `insert into auth_oauth_consent (id, client_id, user_id, scopes, created_at, updated_at)
    values ($1, $1, 'ann', '{notes:read,offline_access}', $2, $2)`,
    [clientId, createdAt],
  );
  await seed(
    `insert into auth_oauth_refresh_token (id, token, client_id, user_id,
      authorization_code_id, resources, scopes, created_at, expires_at)
    values ($1, $1, $2, 'ann', $2, $3, '{notes:read,offline_access}', $4, $5)`,
    [
      token,
      clientId,
      [resource],
      createdAt,
      new Date(createdAt.getTime() + 365 * dayMs),
    ],
  );
  return { clientId, token };
}

/** What the provider writes for one refresh. The token values are their digests. */
async function rotate(
  client: pg.PoolClient,
  token: string,
  at: Date,
): Promise<{ readonly refresh: string; readonly access: string } | null> {
  const second = new Date(Math.floor(at.getTime() / 1000) * 1000);
  const replaced = await client.query<{
    client_id: string;
    authorization_code_id: string;
  }>(
    `update auth_oauth_refresh_token set revoked = $2, rotated_at = $2,
      rotation_replay_response = 'encrypted', rotation_replay_expires_at = $3
    where token = $1 and revoked is null returning client_id, authorization_code_id`,
    [
      token,
      second,
      new Date(second.getTime() + oauthRefreshRepeatSeconds * 1000),
    ],
  );
  const row = replaced.rows[0];
  if (row === undefined) return null;
  const refresh = randomUUID().replaceAll('-', '').padEnd(64, '0');
  const access = randomUUID().replaceAll('-', '').padEnd(64, '0');
  await client.query(
    `insert into auth_oauth_refresh_token (id, token, client_id, user_id,
      authorization_code_id, resources, scopes, created_at, expires_at)
    values ($1, $1, $2, 'ann', $3, $4, '{notes:read,offline_access}', $5, $6)`,
    [
      refresh,
      row.client_id,
      row.authorization_code_id,
      [resource],
      second,
      new Date(second.getTime() + 365 * dayMs),
    ],
  );
  await client.query(
    `insert into auth_oauth_access_token (id, token, client_id, user_id,
      refresh_id, resources, scopes, created_at, expires_at)
    values ($1, $1, $2, 'ann', $3, $4, '{notes:read,offline_access}', $5, $6)`,
    [
      access,
      row.client_id,
      refresh,
      [resource],
      second,
      new Date(Date.now() + hourMs),
    ],
  );
  return { refresh, access };
}

function inRequest<T>(
  token: string,
  run: (client: pg.PoolClient) => Promise<T>,
): Promise<T> {
  return oauthRequestTransaction(
    auth,
    { digest: token, kind: 'token' },
    () => Promise.resolve(null),
    run,
  );
}

async function refresh(token: string, at: Date) {
  const tokens = await inRequest(token, (client) => rotate(client, token, at));
  assert.ok(tokens);
  return tokens;
}

const repeated = (token: string): Promise<OAuthRepeatedRefresh | null> =>
  inRequest(token, (client) => oauthRepeatedRefresh(client, token));

async function restart(token: string) {
  return inRequest(token, async (client) => {
    const replaced = await oauthRepeatedRefresh(client, token);
    assert.ok(replaced);
    assert.equal(replaced.kind, 'unreceived');
    return oauthRestartRefresh(
      client,
      replaced,
      () => rotate(client, token, new Date()),
      (tokens) => tokens !== null,
    );
  });
}

const works = async (access: string): Promise<boolean> =>
  (await resolveOAuthToken(app, access, resource)) !== null;

void test('only the fixed grant-limit database refusal maps to the consent message', () => {
  const limit = { code: 'P0001', message: 'oauth_grant_limit' };
  assert.equal(isOAuthGrantLimit(limit), true);
  assert.equal(isOAuthGrantLimit({ cause: { cause: limit } }), true);
  for (const error of [
    null,
    'oauth_grant_limit',
    { code: '23505', message: 'oauth_grant_limit' },
    { code: 'P0001', message: 'other' },
  ])
    assert.equal(isOAuthGrantLimit(error), false);
  const cycle: { cause?: unknown } = {};
  cycle.cause = cycle;
  assert.equal(isOAuthGrantLimit(cycle), false);
});

void test('parallel refreshes with one token get the same answer', async () => {
  const { token } = await connect();
  const tokens = await refresh(token, new Date());
  assert.equal((await repeated(token))?.kind, 'repeat');
  assert.equal(await works(tokens.access), true);
  assert.equal((await repeated(token))?.kind, 'repeat');
});

void test('a client that lost the answer goes on with the old token after two hours', async () => {
  const { token } = await connect();
  const lost = await refresh(token, new Date(Date.now() - 2 * hourMs));
  const tokens = await restart(token);
  assert.ok(tokens);
  assert.equal(await works(tokens.access), true);
  assert.equal(await works(lost.access), false);
  assert.equal((await repeated(lost.refresh))?.kind, 'reuse');
});

void test('a late second use after somebody used the new token ends the connection', async () => {
  const { token } = await connect();
  const tokens = await refresh(token, new Date(Date.now() - 2 * hourMs));
  assert.equal(await works(tokens.access), true);
  await inRequest(token, async (client) => {
    const replaced = await oauthRepeatedRefresh(client, token);
    assert.equal(replaced?.kind, 'reuse');
    await revokeOAuthReplay(client, replaced);
  });
  assert.equal(await works(tokens.access), false);
});

void test('a refresh with the new token also counts as its use', async () => {
  const { token } = await connect();
  const tokens = await refresh(token, new Date(Date.now() - 2 * hourMs));
  await refresh(tokens.refresh, new Date(Date.now() - hourMs));
  assert.equal((await repeated(token))?.kind, 'reuse');
});

void test('a refused restart keeps the tokens of the first refresh', async () => {
  const { token } = await connect();
  const tokens = await refresh(token, new Date(Date.now() - 2 * hourMs));
  await inRequest(token, async (client) => {
    const replaced = await oauthRepeatedRefresh(client, token);
    assert.ok(replaced);
    await oauthRestartRefresh(
      client,
      replaced,
      () => Promise.resolve(false),
      (accepted) => accepted,
    );
  });
  assert.equal(await works(tokens.access), true);
});

void test('a revoked old token takes the tokens that nobody received with it', async () => {
  const { clientId, token } = await connect();
  const tokens = await refresh(token, new Date());
  await inRequest(token, (client) => revokeOAuthToken(client, token, clientId));
  assert.equal(await works(tokens.access), false);
});

void test('a stored answer goes when its time ends, and not before', async () => {
  const { token } = await connect();
  await refresh(token, new Date());
  const stored = async (): Promise<boolean> => {
    const rows = await auth.query(
      'select rotation_replay_response from auth_oauth_refresh_token where token = $1',
      [token],
    );
    return rows.rows[0]?.rotation_replay_response !== null;
  };
  await clearOAuthRepeats(auth);
  assert.equal(await stored(), true);
  await clearOAuthRepeats(
    auth,
    new Date(Date.now() + (oauthRefreshRepeatSeconds + 1) * 1000),
  );
  assert.equal(await stored(), false);
});

void test('the client sweep keeps a client that can still refresh', async () => {
  const past = new Date(Date.now() - 90 * dayMs);
  const valid = await connect(past);
  const ended = await connect(past);
  await seed(
    'update auth_oauth_refresh_token set expires_at = $2 where client_id = $1',
    [ended.clientId, new Date(Date.now() - dayMs)],
  );
  assert.equal(await expireOAuthClients(auth), 1);
  assert.equal(
    await oauthClientAllowsScope(auth, valid.clientId, 'offline_access'),
    true,
  );
  assert.equal(
    await oauthClientAllowsScope(auth, ended.clientId, 'offline_access'),
    false,
  );
});

void test('only clients that nobody connected use the room for new clients', async () => {
  await connect();
  await seed(
    `delete from auth_oauth_client c where not exists (
      select 1 from auth_oauth_consent g where g.client_id = c.client_id)`,
    [],
  );
  const add = (from: number, to: number): Promise<void> =>
    seed(
      `insert into auth_oauth_client (id, client_id, redirect_uris, created_at)
      select 'open-' || n, 'open-' || n, '{}', now() from generate_series($1::int, $2::int) n`,
      [from, to],
    );
  await add(1, maxUnconnectedOAuthClients - 1);
  assert.equal(await oauthClientRoom(auth), true);
  const register = (id: string) =>
    auth.query(
      `insert into auth_oauth_client (id, client_id, redirect_uris, created_at)
      values ($1, $1, '{}', now())`,
      [id],
    );
  await register('last');
  assert.equal(await oauthClientRoom(auth), false);
  await assert.rejects(register('over'));
});
