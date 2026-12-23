/**
 * The request of a connected app for an account that can give no access,
 * through the real routes of Better Auth and its OAuth provider over a
 * database in memory. The write of a code fails for a locked account, as the
 * guard of the database does. No request leaves the process.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { oauthProvider } from '@better-auth/oauth-provider';
import type { ControlStanding } from '@tidynotebook/core';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import {
  oauthAccessHeld,
  oauthConsentPage,
  oauthPostLogin,
  oauthProviderReturns,
  oauthSignInPage,
} from './oauth-provider-return.ts';

const origin = 'https://notes.example';
const app = 'https://app.example/callback';
const user = 'user-1';
const googleId = '110000000000000000001';

const encoded = (value: unknown): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

// The test runner gives each file its own process, so this stays for the file.
globalThis.fetch = (input) => {
  const url =
    input instanceof Request ? input.url : new URL(String(input)).href;
  if (url !== 'https://oauth2.googleapis.com/token')
    return Promise.reject(new Error(`The test refuses a request to ${url}.`));
  const claims = {
    sub: googleId,
    email: 'a.person@example.com',
    email_verified: true,
    name: 'A Person',
  };
  return Promise.resolve(
    Response.json({
      access_token: 'access',
      token_type: 'Bearer',
      expires_in: 3600,
      id_token: `${encoded({ alg: 'RS256' })}.${encoded(claims)}.signature`,
    }),
  );
};

/** One account that approved the app before, and signs in with Google. */
function installation() {
  let standing: ControlStanding = 'active';
  const now = new Date();
  const dates = { createdAt: now, updatedAt: now };
  const tables = {
    user: [
      {
        id: user,
        email: 'a.person@example.com',
        emailVerified: true,
        name: 'A Person',
        ...dates,
      },
    ],
    session: [],
    account: [
      {
        id: 'account-1',
        userId: user,
        providerId: 'google',
        accountId: googleId,
        ...dates,
      },
    ],
    verification: [],
    oauthClient: [
      {
        id: 'client-1',
        clientId: 'app',
        name: 'App',
        public: true,
        disabled: false,
        tokenEndpointAuthMethod: 'none',
        requirePKCE: true,
        redirectUris: [app],
        grantTypes: ['authorization_code'],
        responseTypes: ['code'],
        scopes: ['notes:read'],
        ...dates,
      },
    ],
    oauthConsent: [
      {
        id: 'consent-1',
        clientId: 'app',
        userId: user,
        scopes: ['notes:read'],
        ...dates,
      },
    ],
    oauthAccessToken: [],
    oauthRefreshToken: [],
    oauthResource: [],
    oauthClientResource: [],
  };
  const auth = betterAuth({
    baseURL: origin,
    basePath: '/api/auth',
    secret: 'a-test-secret-that-is-long-enough-for-better-auth',
    telemetry: { enabled: false },
    logger: { disabled: true },
    database: memoryAdapter(tables),
    databaseHooks: {
      verification: {
        create: {
          before: (row) =>
            standing === 'locked' && row.value.includes('"authorization_code"')
              ? Promise.reject(new Error('OAuth code issuance is refused'))
              : Promise.resolve(),
        },
      },
    },
    socialProviders: {
      google: { clientId: 'google-client', clientSecret: 'google-secret' },
    },
    plugins: [
      oauthProvider({
        loginPage: oauthSignInPage,
        consentPage: oauthConsentPage,
        disableJwtPlugin: true,
        scopes: ['notes:read'],
        silenceWarnings: { oauthAuthServerConfig: true },
        postLogin: oauthPostLogin(
          oauthAccessHeld(
            {
              sessionStanding: () =>
                Promise.resolve({ accountId: 'account', standing }),
            },
            {
              documents: () => Promise.resolve(null),
              accepted: () => Promise.resolve(null),
            },
          ),
        ),
      }),
      oauthProviderReturns,
    ],
  });
  const cookies = new Map<string, string>();
  const send = async (path: string, body?: unknown): Promise<Response> => {
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`);
    const response = await auth.handler(
      new Request(new URL(path, origin), {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          origin,
          cookie: cookie.join('; '),
          // The library redirects only a browser that opens a page.
          ...(body === undefined
            ? { 'sec-fetch-mode': 'navigate' }
            : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    for (const line of response.headers.getSetCookie()) {
      const [, name = '', value = ''] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
      cookies.set(name, value);
    }
    return response;
  };
  /** Where the browser goes next. */
  const follow = async (path: string): Promise<URL> => {
    const response = await send(path);
    assert.equal(response.status, 302, await response.clone().text());
    return new URL(response.headers.get('location') ?? '', origin);
  };
  const authorize = (extra: Record<string, string> = {}): Promise<URL> =>
    follow(
      `/api/auth/oauth2/authorize?${new URLSearchParams({
        client_id: 'app',
        redirect_uri: app,
        response_type: 'code',
        scope: 'notes:read',
        state: 'app-state',
        code_challenge: createHash('sha256').update('v').digest('base64url'),
        code_challenge_method: 'S256',
        ...extra,
      }).toString()}`,
    );
  /** Opens the request with no session, and signs in with Google for it. */
  const signInWithGoogle = async (): Promise<URL> => {
    const page = await authorize();
    assert.equal(page.pathname, oauthSignInPage);
    const start = await send('/api/auth/sign-in/social', {
      provider: 'google',
      oauth_query: page.search.slice(1),
    });
    const body: unknown = await start.json();
    const google = new URL(String(Reflect.get(Object(body), 'url')));
    return follow(
      `/api/auth/callback/google?${new URLSearchParams({
        code: 'code',
        state: google.searchParams.get('state') ?? '',
      }).toString()}`,
    );
  };
  return {
    authorize,
    signInWithGoogle,
    lock: () => {
      standing = 'locked';
    },
  };
}

await test('an active account that approved the app goes back to it after Google', async () => {
  const { authorize, signInWithGoogle } = installation();
  for (const next of [await signInWithGoogle(), await authorize()]) {
    assert.equal(next.origin + next.pathname, app);
    assert.ok(next.searchParams.has('code'));
  }
});

await test('a locked account that approved the app comes to the consent page after Google', async () => {
  const { lock, signInWithGoogle } = installation();
  lock();
  const next = await signInWithGoogle();
  assert.equal(next.origin, origin);
  assert.equal(next.pathname, oauthConsentPage);
  assert.equal(next.searchParams.get('state'), 'app-state');
});

await test('a locked account with a session comes to the consent page, or the app hears why', async () => {
  const { authorize, lock, signInWithGoogle } = installation();
  await signInWithGoogle();
  lock();
  assert.equal((await authorize()).pathname, oauthConsentPage);
  const refused = await authorize({ prompt: 'none' });
  assert.equal(refused.origin + refused.pathname, app);
  assert.equal(refused.searchParams.get('error'), 'interaction_required');
  assert.equal(refused.searchParams.get('state'), 'app-state');
  assert.equal(refused.searchParams.has('code'), false);
});
