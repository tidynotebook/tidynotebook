/**
 * The ID token flow of the Google account button, through the real sign-in
 * route of Better Auth over a database in memory. Better Auth verifies each
 * token with its Google provider. The tests sign tokens with a key of their
 * own and answer the key request of the provider with it, so no request
 * leaves the process. One test runs the redirect flow in the same way, with an
 * answer of its own for the code exchange.
 */
import assert from 'node:assert/strict';
import {
  createSign,
  generateKeyPairSync,
  randomUUID,
  type KeyObject,
} from 'node:crypto';
import test from 'node:test';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import type {
  RegistrationPolicy,
  RegistrationRequest,
} from '@tidynotebook/core';
import { operations } from '@tidynotebook/api-contract';
import {
  consentPendingOperations,
  lockedAccountOperations,
} from '@tidynotebook/core';
import {
  googleSocialProviders,
  identityDatabaseHooks,
  providerAccountOptions,
} from './better-auth.ts';
import { authProblemCode } from './protocol/answers.ts';
import type { GoogleConfig } from './google.ts';
import {
  identityUsers,
  sendSignUpMessage,
  signUpOpen,
  type OpenRegistrationDependencies,
} from './open-registration.ts';
import { createSignUpChallenges } from './proof-of-work.ts';
import {
  providerSignIn,
  type ProviderSignInDependencies,
} from './provider-sign-in.ts';
import { registrationKey } from './registration.ts';
import { createVerificationTokens } from './verification.ts';

const origin = 'https://notes.example';
const clientId = '1234-abcd.apps.googleusercontent.com';
const googleKeys = 'https://www.googleapis.com/oauth2/v3/certs';
const googleTokens = 'https://oauth2.googleapis.com/token';

const googleKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const strangerKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const kid = 'test-key';

// The test runner gives each file its own process, so this stays for the file.
globalThis.fetch = (input) => {
  const url =
    input instanceof Request ? input.url : new URL(String(input)).href;
  if (url === googleTokens)
    return Promise.resolve(
      Response.json({
        access_token: 'access',
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: idToken(),
      }),
    );
  if (url !== googleKeys)
    return Promise.reject(new Error(`The test refuses a request to ${url}.`));
  const jwk = googleKey.publicKey.export({ format: 'jwk' });
  return Promise.resolve(
    Response.json({ keys: [{ ...jwk, kid, alg: 'RS256', use: 'sig' }] }),
  );
};

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

type Claims = Record<string, unknown>;

/** A Google ID token with these claims over the defaults. */
function idToken(
  claims: Claims = {},
  options: { key?: KeyObject; alg?: string } = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: options.alg ?? 'RS256', kid, typ: 'JWT' };
  const payload = {
    iss: 'https://accounts.google.com',
    aud: clientId,
    sub: '110000000000000000001',
    email: 'a.person@example.com',
    email_verified: true,
    name: 'A Person',
    picture: 'https://lh3.googleusercontent.com/a/test',
    iat: now,
    exp: now + 3600,
    nonce: 'page-nonce',
    ...claims,
  };
  const signed = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
  if (options.alg === 'none') return `${signed}.`;
  const signature = createSign('RSA-SHA256')
    .update(signed)
    .sign(options.key ?? googleKey.privateKey);
  return `${signed}.${base64url(signature)}`;
}

type Row = Record<string, unknown>;

/** An installation with its identity tables and accounts in memory. */
function installation(google: Partial<GoogleConfig> = {}) {
  const tables: Record<string, Row[]> = {
    user: [],
    session: [],
    account: [],
    verification: [],
  };
  const accounts = new Map<string, string>();
  const disabled = new Set<string>();
  const made: string[] = [];
  const refs: (string | null)[] = [];
  const locks: string[] = [];
  const taken = new Set<string>();
  let policy: RegistrationPolicy = 'open';
  const registration = {
    identity: {
      register: (request: RegistrationRequest) => {
        if (policy !== 'open') return Promise.resolve(null);
        accounts.set(request.authUserId, request.accountId);
        return Promise.resolve(request.accountId);
      },
      invitationAddress: () => Promise.resolve(null),
      invitationUsed: () => Promise.resolve(false),
      registrationPolicy: () => Promise.resolve(policy),
      accountOf: (id) => Promise.resolve(accounts.get(id) ?? null),
    },
    canonicalOwner: (email) =>
      Promise.resolve(taken.has(email) ? `other+${email}` : null),
    newAccount: {
      limitBytes: 1_000_000n,
      standing: 'active',
      removeAfterSeconds: null,
    },
    serialize: (key, run) => {
      locks.push(key);
      return run();
    },
  } satisfies ProviderSignInDependencies;
  const rules = providerSignIn({
    ...registration,
    onAccountMade: (accountId, { ref }) => {
      made.push(accountId);
      refs.push(ref);
    },
  });
  const config: GoogleConfig = {
    clientId,
    clientSecret: 'GOCSPX-test',
    accountButton: true,
    ...google,
  };
  const auth = betterAuth({
    baseURL: origin,
    basePath: '/api/auth',
    secret: 'a-test-secret-that-is-long-enough-for-better-auth',
    telemetry: { enabled: false },
    logger: { disabled: true },
    database: memoryAdapter(tables),
    databaseHooks: identityDatabaseHooks({
      sessionAllowed: (authUserId) =>
        Promise.resolve(accounts.has(authUserId) && !disabled.has(authUserId)),
      providerSignIn: rules,
    }),
    socialProviders: googleSocialProviders(config),
    account: providerAccountOptions(config),
  });

  /** Adds a local identity with an account, as a password sign-up does. */
  const addLocal = (email: string, emailVerified: boolean): string => {
    const id = randomUUID();
    const now = new Date();
    tables.user?.push({
      id,
      email,
      emailVerified,
      name: '',
      createdAt: now,
      updatedAt: now,
    });
    tables.account?.push({
      id: randomUUID(),
      userId: id,
      providerId: 'credential',
      accountId: id,
      password: 'hash',
      createdAt: now,
      updatedAt: now,
    });
    accounts.set(id, randomUUID());
    return id;
  };

  /** Sends the ID token of the account button to the sign-in route. */
  const signIn = async (
    token: string,
    nonce?: string,
    additionalData?: Record<string, unknown>,
  ) => {
    const response = await auth.handler(
      new Request(`${origin}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({
          provider: 'google',
          callbackURL: '/',
          errorCallbackURL: '/login',
          idToken: nonce === undefined ? { token } : { token, nonce },
          ...(additionalData === undefined ? {} : { additionalData }),
        }),
      }),
    );
    const text = await response.text();
    const body: unknown = text === '' ? null : JSON.parse(text);
    const code =
      body !== null &&
      typeof body === 'object' &&
      typeof Reflect.get(body, 'code') === 'string'
        ? String(Reflect.get(body, 'code'))
        : null;
    return {
      status: response.status,
      body,
      problem:
        response.status >= 400 ? authProblemCode(response.status, code) : null,
      cookies: response.headers.getSetCookie(),
    };
  };

  /**
   * Starts the redirect flow, and opens the callback as the browser does when
   * it comes back from Google. The callback request holds no channel tag.
   */
  const redirectSignIn = async (
    additionalData?: Record<string, unknown>,
    answer: Record<string, string> = { code: 'code' },
  ) => {
    const start = await auth.handler(
      new Request(`${origin}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify({
          provider: 'google',
          callbackURL: '/',
          errorCallbackURL: '/login?ref=hn',
          ...(additionalData === undefined ? {} : { additionalData }),
        }),
      }),
    );
    const body: unknown = await start.json();
    const google = new URL(String(Reflect.get(Object(body), 'url')));
    const callback = new URL(`${origin}/api/auth/callback/google`);
    for (const [name, value] of Object.entries(answer))
      callback.searchParams.set(name, value);
    callback.searchParams.set('state', google.searchParams.get('state') ?? '');
    const cookie = start.headers
      .getSetCookie()
      .map((value) => value.split(';', 1)[0])
      .join('; ');
    const response = await auth.handler(
      new Request(callback, { headers: { cookie } }),
    );
    return { google, response };
  };

  /** Signs up the address by email, with this mail service. */
  const signUpByEmail = async (
    email: string,
    send: () => Promise<void>,
  ): Promise<string> => {
    const dependencies: OpenRegistrationDependencies = {
      users: identityUsers(auth),
      ...registration,
      recordConsent: () => Promise.resolve(),
      documents: () => Promise.resolve(null),
      mail: {
        available: () => Promise.resolve(true),
        current: () => Promise.resolve({ send }),
        send,
        reserve: () =>
          Promise.resolve({ send, giveBack: () => Promise.resolve() }),
      },
      origin,
      pendingHours: 24,
      tokens: createVerificationTokens('a-test-secret-for-the-links'),
      breached: () => Promise.resolve(false),
      challenges: {
        ...createSignUpChallenges('a-test-secret-for-the-proof', 8),
        check: () => Promise.resolve(null),
      },
      humanCheck: null,
      useChallenge: () => Promise.resolve(true),
      clock: () => new Date(),
    };
    const taken = await signUpOpen(dependencies, {
      email,
      name: null,
      proof: { challenge: 'challenge', solution: 'solution' },
      turnstileToken: null,
      clientAddress: '192.0.2.1',
      ref: null,
    });
    assert.ok(taken.ok && taken.value !== null);
    const sent = await sendSignUpMessage(dependencies, taken.value, {
      mailFailed: () => {},
      removalFailed: () => assert.fail('the removal failed'),
    });
    return sent.ok ? 'accepted' : sent.error.code;
  };

  return {
    signIn,
    redirectSignIn,
    signUpByEmail,
    addLocal,
    tables,
    accounts,
    disabled,
    made,
    refs,
    locks,
    taken,
    closeRegistration: () => {
      policy = 'invitation';
    },
  };
}

const googleRows = (tables: Record<string, Row[]>): Row[] =>
  (tables.account ?? []).filter((row) => row.providerId === 'google');

await test('a verified new Google identity gets an account through the one registration path', async () => {
  const site = installation();
  const result = await site.signIn(idToken(), 'page-nonce');
  assert.equal(result.status, 200);
  assert.ok(result.cookies.some((cookie) => cookie.includes('session_token')));
  assert.equal(site.made.length, 1);
  assert.deepEqual(site.locks, [registrationKey('a.person@example.com')]);
  assert.equal(site.tables.user?.length, 1);
  assert.equal(site.tables.session?.length, 1);
});

await test('the account button gives the channel tag of the page to the new account', async () => {
  for (const [data, ref] of [
    [{ ref: 'hn' }, 'hn'],
    [{ ref: 'person@example.com' }, null],
    [{ ref: { hn: true } }, null],
    [undefined, null],
  ] as const) {
    const site = installation();
    const result = await site.signIn(idToken(), 'page-nonce', data);
    assert.equal(result.status, 200);
    assert.deepEqual(site.refs, [ref]);
  }
});

await test('the redirect flow keeps the channel tag on the server until the callback', async () => {
  for (const [data, ref] of [
    [{ ref: 'reddit' }, 'reddit'],
    [{ ref: 'person@example.com' }, null],
    [undefined, null],
  ] as const) {
    const site = installation();
    const { google, response } = await site.redirectSignIn(data);
    assert.equal(google.href.includes('reddit'), false);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/');
    assert.deepEqual(site.refs, [ref]);
  }
});

await test('a cancelled Google sign-in keeps the channel tag for the next attempt', async () => {
  const site = installation();
  const { response } = await site.redirectSignIn(
    { ref: 'hn' },
    { error: 'access_denied' },
  );
  assert.equal(response.status, 302);
  const back = new URL(response.headers.get('location') ?? '', origin);
  assert.equal(back.origin, origin);
  assert.equal(back.pathname, '/login');
  assert.equal(back.searchParams.get('ref'), 'hn');
  assert.equal(back.searchParams.get('error'), 'access_denied');
  assert.deepEqual(site.refs, []);
});

await test('an account that exists reports no channel tag', async () => {
  const site = installation();
  site.addLocal('a.person@example.com', true);
  const result = await site.signIn(idToken(), 'page-nonce', { ref: 'hn' });
  assert.equal(result.status, 200);
  assert.deepEqual(site.refs, []);
});

await test('the ID token path stores no Google token', async () => {
  const site = installation();
  const first = await site.signIn(idToken(), 'page-nonce');
  assert.equal(first.status, 200);
  const [row] = googleRows(site.tables);
  assert.ok(row !== undefined);
  assert.equal(row.idToken ?? null, null);
  assert.equal(row.accessToken ?? null, null);
  assert.equal(row.refreshToken ?? null, null);
  assert.equal(row.accessTokenExpiresAt ?? null, null);
  assert.equal(row.refreshTokenExpiresAt ?? null, null);

  // A second sign-in updates the record, and it stays without tokens.
  assert.equal((await site.signIn(idToken(), 'page-nonce')).status, 200);
  assert.equal(googleRows(site.tables).length, 1);
  assert.equal(googleRows(site.tables)[0]?.idToken ?? null, null);
});

await test('an address that Google did not verify gets no account and no user row', async () => {
  const site = installation();
  const result = await site.signIn(
    idToken({ email_verified: false }),
    'page-nonce',
  );
  assert.equal(result.status, 403);
  assert.equal(result.problem, 'provider_address_unverified');
  assert.equal(site.tables.user?.length, 0);
  assert.equal(site.tables.session?.length, 0);
  assert.equal(site.made.length, 0);
});

await test('an installation that takes accounts by invitation refuses a new Google identity before the user row', async () => {
  const site = installation();
  site.closeRegistration();
  const result = await site.signIn(idToken(), 'page-nonce');
  assert.equal(result.status, 403);
  assert.equal(result.problem, 'registration_closed');
  assert.equal(site.tables.user?.length, 0);
  assert.equal(site.made.length, 0);
});

await test('another spelling of a mailbox that an account uses is refused', async () => {
  const site = installation();
  site.taken.add('a.person@example.com');
  const result = await site.signIn(idToken(), 'page-nonce');
  assert.equal(result.status, 403);
  assert.equal(result.problem, 'mailbox_taken');
  assert.equal(site.tables.user?.length, 0);
  assert.equal(site.made.length, 0);
});

await test('a verified Google identity joins an account whose own address is verified', async () => {
  const site = installation();
  const local = site.addLocal('a.person@example.com', true);
  const result = await site.signIn(idToken(), 'page-nonce');
  assert.equal(result.status, 200);
  assert.equal(site.made.length, 0);
  assert.equal(site.tables.user?.length, 1);
  assert.equal(googleRows(site.tables)[0]?.userId, local);
  assert.equal(site.tables.session?.[0]?.userId, local);
});

await test('a Google identity never joins an account whose own address is not verified', async () => {
  const site = installation();
  site.addLocal('a.person@example.com', false);
  const result = await site.signIn(idToken(), 'page-nonce');
  assert.equal(result.status, 401);
  assert.equal(result.problem, 'provider_account_not_linked');
  assert.equal(googleRows(site.tables).length, 0);
  assert.equal(site.tables.session?.length, 0);
});

await test('a person whose sign-up message was refused gets an account with Google', async () => {
  const site = installation();
  assert.equal(
    await site.signUpByEmail('a.person@example.com', () =>
      Promise.reject(
        new Error('You have exceeded your daily email sending quota.'),
      ),
    ),
    'sign_ups_paused',
  );
  assert.equal(site.tables.user?.length, 0);
  const result = await site.signIn(idToken(), 'page-nonce');
  assert.equal(result.status, 200);
  assert.equal(site.made.length, 1);
  assert.equal(site.tables.user?.length, 1);
  assert.equal(
    googleRows(site.tables)[0]?.userId,
    site.tables.session?.[0]?.userId,
  );
});

await test('a Google identity that Google did not verify never joins an account', async () => {
  const site = installation();
  site.addLocal('a.person@example.com', true);
  const result = await site.signIn(
    idToken({ email_verified: false }),
    'page-nonce',
  );
  assert.equal(result.status, 401);
  assert.equal(result.problem, 'provider_account_not_linked');
  assert.equal(googleRows(site.tables).length, 0);
  assert.equal(site.tables.session?.length, 0);
});

await test('a disabled account gets no session from the account button', async () => {
  const site = installation();
  const local = site.addLocal('a.person@example.com', true);
  site.disabled.add(local);
  const result = await site.signIn(idToken(), 'page-nonce');
  assert.equal(result.status, 403);
  assert.equal(result.problem, 'account_unavailable');
  assert.equal(site.tables.session?.length, 0);
  assert.equal(site.made.length, 0);
});

await test('Better Auth refuses a token that is not a valid Google ID token for this client', async () => {
  const now = Math.floor(Date.now() / 1000);
  const refused: readonly [string, string, string | undefined][] = [
    [
      'another audience',
      idToken({ aud: 'other.apps.googleusercontent.com' }),
      'page-nonce',
    ],
    [
      'another issuer',
      idToken({ iss: 'https://accounts.example.com' }),
      'page-nonce',
    ],
    [
      'an expired token',
      idToken({ iat: now - 7200, exp: now - 3600 }),
      'page-nonce',
    ],
    ['an old token', idToken({ iat: now - 7200 }), 'page-nonce'],
    ['another nonce', idToken(), 'another-nonce'],
    [
      'another signer',
      idToken({}, { key: strangerKey.privateKey }),
      'page-nonce',
    ],
    ['no signature', idToken({}, { alg: 'none' }), 'page-nonce'],
    ['no token at all', 'not-a-token', 'page-nonce'],
  ];
  for (const [name, token, nonce] of refused) {
    const site = installation();
    const result = await site.signIn(token, nonce);
    assert.equal(result.status, 401, name);
    assert.equal(result.problem, 'unauthenticated', name);
    assert.equal(site.tables.user?.length, 0, name);
    assert.equal(site.tables.session?.length, 0, name);
  }
});

await test('with the account button off, the sign-in route takes no ID token', async () => {
  const site = installation({ accountButton: false });
  const result = await site.signIn(idToken(), 'page-nonce');
  assert.equal(result.status, 404);
  assert.equal(site.tables.user?.length, 0);
});

await test('the ID token reaches the one operation that the consent gate keeps', () => {
  // A new account from either Google flow starts with no consent, so every
  // other operation of its session answers consent_required until the
  // person accepts the current terms and privacy notice. The ID token goes to
  // the same operation as the start of the redirect flow.
  const signIn = operations.filter(
    (operation) => operation.path === '/api/auth/sign-in/social',
  );
  assert.deepEqual(
    signIn.map((operation) => operation.id),
    ['signInWithProvider'],
  );
  assert.ok(consentPendingOperations.includes('signInWithProvider'));
  assert.ok(lockedAccountOperations.includes('signInWithProvider'));
});
