import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import {
  isOperationalError,
  oauthRefreshLifetimeSeconds,
  oauthRefreshRepeatSeconds,
} from '@tidynotebook/core';
import pg from 'pg';
import { loadServerConfig } from '../config.ts';
import { authQueries, buildAuth } from './better-auth.ts';
import { resetPasswordLink } from './reset-links.ts';
import {
  oauthCreateRequested,
  oauthNormalizedPrompt,
} from './oauth-provider-adapter.ts';
import { authProblemCode, withoutSessionToken } from './protocol/answers.ts';
import { readProperty } from '../values.ts';
import { oauthAuthorizationRequest } from './protocol/oauth-requests.ts';

await test('the resource default preserves a POST authorization form', async () => {
  const body = 'client_id=test-client&response_type=code&state=test-state';
  const request = new Request(
    'https://notes.example/api/auth/oauth2/authorize',
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    },
  );
  const forwarded = await oauthAuthorizationRequest(
    request,
    'https://mcp.notes.example/mcp',
    () => Promise.resolve(true),
  );
  assert.equal(forwarded, request);
  assert.equal(await forwarded.text(), body);
});

await test('prompt normalization trims and deduplicates in first token order', () => {
  for (const [input, expected] of [
    ['\tlogin\t', 'login'],
    ['login\n', 'login'],
    ['\tlogin\t consent', 'login consent'],
    ['login login consent', 'login consent'],
    [' consent  login consent login ', 'consent login'],
    [' create login create consent login ', 'create login consent'],
    ['none none', 'none'],
    ['select_account select_account', 'select_account'],
    ['creates Create cre ate', 'creates Create cre ate'],
    ['login\tconsent', 'login\tconsent'],
    ['', undefined],
    [' \t \n ', undefined],
  ]) {
    assert.ok(typeof input === 'string');
    assert.equal(oauthNormalizedPrompt(input), expected);
  }
});

await test('the create refusal trims each space-separated prompt token', () => {
  const spaces = [
    ' ',
    '\t',
    '\n',
    '\r',
    '\v',
    '\f',
    '\u00a0',
    '\u1680',
    '\u2000',
    '\u2001',
    '\u2002',
    '\u2003',
    '\u2004',
    '\u2005',
    '\u2006',
    '\u2007',
    '\u2008',
    '\u2009',
    '\u200a',
    '\u2028',
    '\u2029',
    '\u202f',
    '\u205f',
    '\u3000',
    '\ufeff',
  ];
  for (const space of spaces) {
    for (const prompt of [
      `${space}create${space}`,
      `login ${space}create${space} consent`,
      `create${space}`,
    ])
      assert.equal(oauthCreateRequested(prompt), true, JSON.stringify(prompt));
  }
});

await test('the create refusal compares whole tokens with the same case', () => {
  for (const prompt of [
    'creates',
    'xcreate',
    'Create',
    'cre ate',
    '',
    'login consent',
    'login\tcreate',
    'create\nconsent',
    undefined,
    null,
    false,
    0,
    ['create'],
    { prompt: 'create' },
  ])
    assert.equal(oauthCreateRequested(prompt), false, JSON.stringify(prompt));
});

await test('a sign-in answer loses its session token', () => {
  const answer = {
    redirect: false,
    token: 'raw-session-token',
    user: { id: 'u1' },
  };
  assert.deepEqual(withoutSessionToken(answer), {
    redirect: false,
    user: { id: 'u1' },
  });
});

await test('a get-session answer loses the token inside the session', () => {
  const answer = {
    user: { id: 'u1', email: 'owner@example.test' },
    session: { id: 's1', expiresAt: '2026-01-01T00:00:00.000Z', token: 'raw' },
  };
  assert.deepEqual(withoutSessionToken(answer), {
    user: { id: 'u1', email: 'owner@example.test' },
    session: { id: 's1', expiresAt: '2026-01-01T00:00:00.000Z' },
  });
});

await test('an answer that carries the token twice loses both copies', () => {
  const answer = { token: 'raw', session: { id: 's1', token: 'raw' } };
  assert.deepEqual(withoutSessionToken(answer), { session: { id: 's1' } });
});

await test('an answer without a token is unchanged', () => {
  assert.deepEqual(withoutSessionToken({ status: true }), { status: true });
  assert.deepEqual(withoutSessionToken(null), null);
  assert.deepEqual(withoutSessionToken([1, 2]), [1, 2]);
  assert.deepEqual(withoutSessionToken('text'), 'text');
});

await test('a refusal of a sign-in names what the person can do', () => {
  assert.equal(
    authProblemCode(400, 'invalid_signature'),
    'oauth_request_invalid',
  );
  assert.equal(
    authProblemCode(403, 'EMAIL_NOT_VERIFIED'),
    'address_unverified',
  );
  assert.equal(
    authProblemCode(403, 'ACCOUNT_UNAVAILABLE'),
    'account_unavailable',
  );
  assert.equal(authProblemCode(403, null), 'forbidden');
  assert.equal(authProblemCode(400, 'PASSWORD_BREACHED'), 'password_breached');
});

await test('a reset link opens the application with the token in the fragment', () => {
  assert.equal(
    resetPasswordLink('https://notes.example.com', 'abc'),
    'https://notes.example.com/reset-password#abc',
  );
});

const url = 'postgres://test:test@127.0.0.1:1/test';
const origin = 'http://127.0.0.1';
const secret = 'test-secret-value-for-unit-checks';
const config = loadServerConfig({
  TIDYNOTEBOOK_ORIGIN: origin,
  TIDYNOTEBOOK_MCP_ORIGIN: origin,
  TIDYNOTEBOOK_DATABASE_URL: url,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: 'postgres://auth:auth@127.0.0.1:1/test',
  TIDYNOTEBOOK_STORAGE_ROOT: '/var/lib/notesapp',
  TIDYNOTEBOOK_AUTH_SECRET: secret,
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
});

await test('the provider answers a repeated refresh, and this server limits it', () => {
  const { options } = buildAuth(
    config,
    { mail: null, sessionAllowed: () => Promise.resolve(true) },
    authQueries(new pg.Pool({ connectionString: url })),
    new Set(),
  );
  const provider = options.plugins.find(({ id }) => id === 'oauth-provider');
  assert.ok(provider);
  const settings: unknown = Reflect.get(provider, 'options');
  assert.equal(
    readProperty(settings, 'refreshTokenReuseInterval'),
    oauthRefreshRepeatSeconds,
  );
  assert.equal(
    readProperty(settings, 'refreshTokenExpiresIn'),
    oauthRefreshLifetimeSeconds,
  );
  assert.equal(options.rateLimit.customRules['/oauth2/token'], false);
});

await test('a session that the database cannot read is an outage and not a refusal', async () => {
  const pool = new pg.Pool({ connectionString: url });
  let outage = true;
  Object.defineProperty(pool, 'query', {
    value: ({ text }: { text: string }) =>
      outage && text.includes('auth_session')
        ? Promise.reject(Object.assign(new Error('timeout'), { code: '57014' }))
        : Promise.resolve({ rows: [], rowCount: 1 }),
  });
  const auth = buildAuth(
    config,
    { mail: null, sessionAllowed: () => Promise.resolve(true) },
    authQueries(pool),
    new Set(),
  );
  const signature = createHmac('sha256', secret)
    .update('token')
    .digest('base64');
  const ask = () =>
    auth.handler(
      new Request(`${origin}/api/auth/oauth2/public-client?client_id=a`, {
        headers: {
          cookie: `notesapp_session=${encodeURIComponent(`token.${signature}`)}`,
        },
      }),
    );
  await assert.rejects(
    ask(),
    (error) => isOperationalError(error) && error.kind === 'unavailable',
  );
  outage = false;
  assert.equal((await ask()).status, 401);
});

await test('a sign-out ends the session and leaves the tokens of connected apps', async () => {
  const pool = new pg.Pool({ connectionString: url });
  const statements: string[] = [];
  const session: Record<string, unknown> = {
    id: 'session',
    token: 'token',
    user_id: 'user',
    expires_at: new Date(Date.now() + 60_000),
    created_at: new Date(),
    updated_at: new Date(),
  };
  const query = ({ text }: { text: string }) => {
    statements.push(text);
    const columns = /^select (?<columns>.+?) from "auth_session"/.exec(text)
      ?.groups?.columns;
    const row = columns
      ?.split(', ')
      .map((column) => session[column.replace(/^.*\.|"/g, '')] ?? null);
    return Promise.resolve({
      rows: row === undefined ? [] : [row],
      rowCount: 1,
    });
  };
  Object.defineProperty(pool, 'query', { value: query });
  Object.defineProperty(pool, 'connect', {
    value: () => Promise.resolve({ query, release: () => {} }),
  });
  const auth = buildAuth(
    config,
    { mail: null, sessionAllowed: () => Promise.resolve(true) },
    authQueries(pool),
    new Set(),
  );
  const signature = createHmac('sha256', secret)
    .update('token')
    .digest('base64');
  const answer = await auth.handler(
    new Request(`${origin}/api/auth/sign-out`, {
      method: 'POST',
      headers: {
        cookie: `notesapp_session=${encodeURIComponent(`token.${signature}`)}`,
        origin,
      },
    }),
  );
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get('clear-site-data'), '"cache"');
  assert.ok(
    statements.some((text) => /^delete from "auth_session"/.test(text)),
  );
  assert.deepEqual(
    statements.filter((text) =>
      /auth_oauth_(?:access|refresh)_token/.test(text),
    ),
    [],
  );
});
