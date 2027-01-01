import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import Fastify from 'fastify';
import pg from 'pg';
import { loadServerConfig } from '../../config.ts';
import { AttemptCounters } from '../../plugins/attempt-store.ts';
import { authQueries, buildAuth, type AuthOptions } from '../better-auth.ts';
import { answerConsent } from './oauth-consent.ts';
import { handleOAuth } from './oauth.ts';
import { toWebRequest } from './web-request.ts';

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

/**
 * A pool in which another request always makes the counter row first. As in
 * PostgreSQL, a transaction refuses each statement after its first failure.
 */
function racedPool(): { pool: pg.Pool; begun: () => number } {
  let begun = 0;
  const pool = new pg.Pool({ connectionString: url });
  const refuse = (code: string) =>
    Promise.reject(Object.assign(new Error('refused'), { code }));
  const connect = () => {
    begun += 1;
    let aborted = false;
    const query = (statement: string | { readonly text: string }) => {
      const text = typeof statement === 'string' ? statement : statement.text;
      if (text === 'rollback') return Promise.resolve({ rows: [] });
      if (aborted) return refuse('25P02');
      if (/^insert into "?auth_rate_limit/i.test(text)) {
        aborted = true;
        return refuse('23505');
      }
      return Promise.resolve({
        rows: text.includes('auth_oauth_client where client_id=$1')
          ? [{ present: true }]
          : text.includes('auth_oauth_consent where user_id')
            ? [{ count: 0, existing: false }]
            : [],
        rowCount: 0,
      });
    };
    return Promise.resolve(
      Object.assign(new pg.Client(), { query, release: () => {} }),
    );
  };
  Object.defineProperty(pool, 'connect', { value: connect });
  Object.defineProperty(pool, 'query', {
    value: () => Promise.resolve({ rows: [], rowCount: 0 }),
  });
  return { pool, begun: () => begun };
}

function optionsOf(pool: pg.Pool): AuthOptions {
  return {
    mail: null,
    sessionAllowed: () => Promise.resolve(true),
    oauth: { attempts: new AttemptCounters(), pool },
  };
}

await test('a revocation answers when another request makes the counter first, and it keeps its limit', async () => {
  const { pool, begun } = racedPool();
  const options = optionsOf(pool);
  const auth = buildAuth(config, options, authQueries(pool), new Set());
  const path = '/api/auth/oauth2/revoke';
  const app = Fastify();
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'buffer' },
    (_request, body, next) => {
      next(null, body);
    },
  );
  app.post(path, async (request, reply) => {
    const answer = await handleOAuth(
      config,
      auth,
      undefined,
      { pool, options },
      request,
      path,
      toWebRequest(origin, request),
      () => undefined,
    );
    return reply.status(answer.status).send(answer.body);
  });
  const revoke = () =>
    app.inject({
      method: 'POST',
      url: path,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'client_id=unknown&token=unknown',
    });
  try {
    const first = await revoke();
    assert.equal(first.statusCode, 400);
    assert.equal(first.json<{ error: string }>().error, 'invalid_client');
    for (let sent = 1; sent < config.rateLimit.max; sent += 1) await revoke();
    const transactions = begun();
    const refused = await revoke();
    assert.equal(refused.statusCode, 429);
    assert.deepEqual(refused.json(), { error: 'temporarily_unavailable' });
    assert.equal(begun(), transactions);
  } finally {
    await app.close();
  }
});

await test('a consent reaches the provider when another request makes the counter first', async () => {
  const { pool } = racedPool();
  const fields = new URLSearchParams({
    client_id: 'client',
    exp: String(Math.floor(Date.now() / 1000) + 600),
  });
  const signature = createHmac('sha256', secret)
    .update(fields.toString())
    .digest('base64');
  const query = `${fields.toString()}&sig=${encodeURIComponent(signature)}`;
  const answer = await answerConsent(
    config,
    { pool, options: optionsOf(pool) },
    { userId: 'person', clientId: 'client', query, accepted: true },
    new Request(`${origin}/api/auth/oauth2/consent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ accept: true, oauth_query: query }),
    }),
  );
  // The provider finds no session in this pool. Its own refusal proves that
  // the transaction still took statements.
  assert.equal(answer.status, 401);
});
