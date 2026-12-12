/** Public setup and authentication routes apply one explicit attempt limit. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  configureClient,
  getSetupStatus,
  signInWithPassword,
} from '@tidynotebook/api-client';
import { createApp, loadServerConfig } from '@tidynotebook/server';
import { createDisposableDatabase } from './support/database.ts';

/** The HTTP response of a generated call, or a clear test failure. */
function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'tidynotebook-rate-limit-'));
const config = loadServerConfig({
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
  TIDYNOTEBOOK_AUTH_SECRET: 'rate-limit-test-secret-value-0123456789',
  TIDYNOTEBOOK_ADDITIONAL_ORIGINS: 'http://localhost',
  TIDYNOTEBOOK_LOG_LEVEL: 'silent',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  TIDYNOTEBOOK_RATE_LIMIT_WINDOW_S: '60',
  TIDYNOTEBOOK_RATE_LIMIT_MAX: '2',
});
const app = await createApp(config);
await app.listen({ host: '127.0.0.1', port: 0 });
const address = app.server.address();
if (address === null || typeof address === 'string')
  throw new Error('The rate limit test server did not bind a TCP port.');
configureClient(`http://127.0.0.1:${String(address.port)}`, undefined);

await test('the setup routes return 429 after the configured limit', async () => {
  const first = await getSetupStatus();
  const second = await getSetupStatus();
  const limited = await getSetupStatus();

  assert.equal(responseOf(first.response).status, 200);
  assert.equal(responseOf(second.response).status, 200);
  assert.equal(responseOf(limited.response).status, 429);
  assert.equal(
    typeof limited.error === 'object' &&
      limited.error !== null &&
      'code' in limited.error
      ? limited.error.code
      : null,
    'rate_limited',
  );
});

await test('the authentication routes return 429 after the configured limit', async () => {
  const body = {
    email: 'missing@notes.invalid',
    password: 'missing-password',
  };
  const first = await signInWithPassword({
    headers: { origin: config.origin },
    body,
  });
  const second = await signInWithPassword({
    headers: { origin: config.origin },
    body,
  });
  const limited = await signInWithPassword({
    headers: { origin: config.origin },
    body,
  });

  assert.equal(responseOf(first.response).status, 401);
  assert.equal(responseOf(second.response).status, 401);
  assert.equal(responseOf(limited.response).status, 429);
});

await test('each route limit and the account limit of a sign-in apply on their own', async () => {
  const routed = await createApp(
    loadServerConfig({
      TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
      TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
      TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
      TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
      TIDYNOTEBOOK_AUTH_SECRET: 'rate-limit-test-secret-value-0123456789',
      TIDYNOTEBOOK_LOG_LEVEL: 'silent',
      TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
      TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
      TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
      TIDYNOTEBOOK_RATE_LIMIT_MAX: '100',
      TIDYNOTEBOOK_SIGNIN_RATE_LIMIT_MAX: '3',
      TIDYNOTEBOOK_SIGNIN_ACCOUNT_RATE_LIMIT_MAX: '2',
      TIDYNOTEBOOK_PASSWORD_RESET_RATE_LIMIT_MAX: '1',
      TIDYNOTEBOOK_SIGNUP_RATE_LIMIT_MAX: '1',
      // The test reaches the server from one host, so the loopback proxy
      // gives each attempt the client address that the test names.
      TIDYNOTEBOOK_TRUSTED_PROXIES: 'loopback',
    }),
  );
  try {
    const signIn = (client: string, email: string) =>
      routed.inject({
        method: 'POST',
        url: '/api/auth/sign-in/email',
        headers: {
          host: '127.0.0.1',
          origin: 'http://127.0.0.1',
          'x-forwarded-for': client,
          'content-type': 'application/json',
        },
        payload: { email, password: 'missing-password' },
      });
    // The account limit counts every client address together.
    const target = 'target@notes.invalid';
    const statuses = [];
    for (const client of ['198.51.100.1', '198.51.100.2', '198.51.100.3'])
      statuses.push((await signIn(client, target)).statusCode);
    assert.deepEqual(statuses, [401, 401, 429]);
    // The address of an account is counted in its stored form.
    assert.equal(
      (await signIn('198.51.100.4', 'TARGET@notes.invalid')).statusCode,
      429,
    );
    // The limit of one client address counts its attempts at any account.
    const client = '198.51.100.9';
    const byClient = [];
    for (let index = 0; index < 4; index += 1)
      byClient.push(
        (await signIn(client, `other-${String(index)}@notes.invalid`))
          .statusCode,
      );
    assert.deepEqual(byClient, [401, 401, 401, 429]);
    const reset = async () =>
      (
        await routed.inject({
          method: 'POST',
          url: '/api/auth/request-password-reset',
          headers: {
            host: '127.0.0.1',
            origin: 'http://127.0.0.1',
            'x-forwarded-for': '198.51.100.20',
            'content-type': 'application/json',
          },
          payload: { email: 'reset@notes.invalid' },
        })
      ).statusCode;
    const firstReset = await reset();
    assert.notEqual(firstReset, 429);
    assert.equal(await reset(), 429);
    const challenge = async () =>
      (
        await routed.inject({
          method: 'GET',
          url: '/api/registrations/challenge',
          headers: {
            host: '127.0.0.1',
            origin: 'http://127.0.0.1',
            'x-forwarded-for': '198.51.100.30',
          },
        })
      ).statusCode;
    assert.notEqual(await challenge(), 429);
    assert.equal(await challenge(), 429);
  } finally {
    await routed.close();
  }
});

await app.close();
await database.destroy();
await rm(storageRoot, { recursive: true, force: true });
