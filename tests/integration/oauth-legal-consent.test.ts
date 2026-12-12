/**
 * OAuth clients and the consent to the legal documents (records 0120, 0226).
 *
 * A session whose account has not accepted the current versions approves no
 * new client and gets no new code for a client that it approved before. The
 * check reads the session cookie, which the provider reads, also when the
 * request carries a personal key too.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  acceptLegalDocuments,
  configureClient,
  createApiKey,
  giveOAuthConsent,
  registerOAuthClient,
  signInWithPassword,
} from '@tidynotebook/api-client';
import {
  bootstrapOwner,
  createApp,
  loadServerConfig,
} from '@tidynotebook/server';
import { oauthConsentRoute } from '../../apps/web/src/lib/oauth-entry.ts';
import {
  oauthAcceptedScope,
  oauthRequest,
} from '../../apps/web/src/lib/oauth-consent.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { createDisposableDatabase, openSession } from './support/database.ts';
import { testEnvironment } from './support/server.ts';

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'tidynotebook-oauth-legal-'));
const environment = (termsVersion: string) => ({
  ...testEnvironment(storageRoot),
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_MCP_ORIGIN: 'https://mcp.notes.invalid',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_RATE_LIMIT_MAX: '2000',
  TIDYNOTEBOOK_BREACH_CHECK: 'off',
  TIDYNOTEBOOK_TERMS_URL: 'https://example.test/terms',
  TIDYNOTEBOOK_TERMS_VERSION: termsVersion,
  TIDYNOTEBOOK_PRIVACY_URL: 'https://example.test/privacy',
  TIDYNOTEBOOK_PRIVACY_VERSION: 'p1',
});
const config = loadServerConfig(environment('t1'));
const email = 'oauth-legal@notes.invalid';
const password = 'oauth-legal-owner-password';
const challenge = createHash('sha256')
  .update('b'.repeat(43))
  .digest('base64url');
const callback = 'http://127.0.0.1:49152/callback';
const origin = { origin: config.origin };
await bootstrapOwner({ config, email, name: 'Owner', password });

async function serve(termsVersion: string) {
  const served = await createApp(loadServerConfig(environment(termsVersion)));
  await served.listen({ host: '127.0.0.1', port: 0 });
  const address = served.server.address();
  assert.ok(address && typeof address !== 'string');
  configureClient(`http://127.0.0.1:${String(address.port)}`, undefined);
  return served;
}

function authorization(clientId: string, prompt: boolean): string {
  return `/api/auth/oauth2/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: callback,
    scope: 'notes:read offline_access',
    resource: `${config.mcpOrigin}/mcp`,
    state: 'legal',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...(prompt ? { prompt: 'consent' } : {}),
  })}`;
}

async function register(): Promise<string> {
  const result = await registerOAuthClient({
    body: {
      client_name: 'Agent',
      redirect_uris: [callback],
      application_type: 'native',
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
  });
  assert.equal(result.response?.status, 201, JSON.stringify(result.error));
  assert.ok(result.data);
  return result.data.client_id;
}

let app = await serve('t1');
try {
  const signedIn = await signInWithPassword({
    headers: origin,
    body: { email, password },
  });
  assert.ok(signedIn.response);
  const cookie = signedIn.response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  const session = { ...origin, cookie };
  const authorize = (clientId: string, prompt: boolean, withCookie = true) =>
    app.inject({
      url: authorization(clientId, prompt),
      headers: withCookie ? { cookie } : {},
    });
  const location = (answer: { headers: Record<string, unknown> }) =>
    new URL(String(answer.headers['location']), config.origin);
  const accepted = await acceptLegalDocuments({
    headers: session,
    body: { termsVersion: 't1', privacyVersion: 'p1' },
  });
  assert.equal(accepted.response?.status, 200);

  // One client is approved, and a second waits on its consent page.
  const approved = await register();
  const asked = oauthRequest(location(await authorize(approved, true)).search);
  assert.ok(asked);
  const given = await giveOAuthConsent({
    headers: session,
    body: {
      accept: true,
      oauth_query: asked.query,
      scope: oauthAcceptedScope(asked, { notes: 'read', tasks: 'none' }),
    },
  });
  assert.ok(given.data, JSON.stringify(given.error));
  assert.ok(new URL(given.data.url).searchParams.get('code'));
  const waiting = await register();
  const page = location(await authorize(waiting, true));
  assert.equal(page.pathname, oauthConsentRoute);
  const pending = oauthRequest(page.search);
  assert.ok(pending);
  const key = await createApiKey({ headers: session, body: { name: 'Key' } });
  assert.ok(key.data, JSON.stringify(key.error));
  const bearer = `Bearer ${key.data.token}`;

  await app.close();
  app = await serve('t2');

  await test('a session without consent approves no new client, also with a personal key beside it', async () => {
    const both: Record<string, string>[] = [
      session,
      { ...session, authorization: bearer },
    ];
    for (const headers of both) {
      const refused: Awaited<ReturnType<typeof giveOAuthConsent>> =
        await giveOAuthConsent({
          headers,
          body: {
            accept: true,
            oauth_query: pending.query,
            scope: oauthAcceptedScope(pending, {
              notes: 'read',
              tasks: 'none',
            }),
          },
        });
      assert.equal(refused.response?.status, 403);
      assert.deepEqual(refused.error, { error: 'access_denied' });
    }
  });

  await test('a session without consent gets no new code for a client it approved', async () => {
    const direct = await authorize(approved, false);
    assert.equal(direct.statusCode, 302, direct.body);
    assert.equal(location(direct).origin, config.origin);
    assert.equal(location(direct).pathname, '/');
    assert.equal(location(direct).searchParams.get('code'), null);
    // A sign-in with the signed request resumes it, and gets no code either.
    const start = await authorize(approved, false, false);
    assert.equal(start.statusCode, 302, start.body);
    const resumed = await signInWithPassword({
      headers: origin,
      body: {
        email,
        password,
        oauth_query: location(start).search.slice(1),
      },
    });
    assert.ok(resumed.data, JSON.stringify(resumed.error));
    assert.ok(resumed.data.url);
    const target = new URL(resumed.data.url, config.origin);
    assert.equal(target.pathname, '/');
    assert.equal(target.searchParams.get('code'), null);
  });

  await test('after consent the approved client gets a code again', async () => {
    const consented = await acceptLegalDocuments({
      headers: session,
      body: { termsVersion: 't2', privacyVersion: 'p1' },
    });
    assert.equal(consented.response?.status, 200);
    const direct = await authorize(approved, false);
    assert.equal(direct.statusCode, 302, direct.body);
    assert.equal(location(direct).origin, new URL(callback).origin);
    assert.ok(location(direct).searchParams.get('code'));
  });

  await test('an approval that waits for the OAuth lock checks consent again under it', async () => {
    const late = await register();
    const asked = oauthRequest(location(await authorize(late, true)).search);
    assert.ok(asked);
    const holder = await openSession(database.migrationUrl);
    try {
      const [user] = await holder.query<{ id: string; account: string }>(
        'select id, public.notesapp_oauth_account(id)::text as account from auth_user where email = $1',
        [email],
      );
      assert.ok(user);
      await holder.query('begin');
      await holder.query('select notesapp_oauth_lock_pair($1, $2)', [
        late,
        user.id,
      ]);
      // The terms change while the approval waits: its consent goes.
      await holder.query('delete from account_consents where account_id = $1', [
        user.account,
      ]);
      const approval = giveOAuthConsent({
        headers: session,
        body: {
          accept: true,
          oauth_query: asked.query,
          scope: oauthAcceptedScope(asked, { notes: 'read', tasks: 'none' }),
        },
      });
      const deadline = Date.now() + 4000;
      for (;;) {
        const [waiting] = await holder.query<{ count: number }>(
          "select count(*)::int as count from pg_locks where locktype = 'advisory' and not granted",
        );
        if ((waiting?.count ?? 0) > 0) break;
        assert.ok(Date.now() < deadline, 'The approval did not wait.');
        await delay(10);
      }
      await holder.query('commit');
      const answer = await approval;
      assert.equal(answer.response?.status, 403);
      assert.deepEqual(answer.error, { error: 'access_denied' });
    } finally {
      await holder.query('rollback').catch(() => {});
      await holder.close();
    }
  });
} finally {
  await app.close();
  await database.destroy();
  await rm(storageRoot, { recursive: true, force: true });
}
