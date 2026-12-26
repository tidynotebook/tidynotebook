import assert from 'node:assert/strict';
import test from 'node:test';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { identityDatabaseHooks } from './better-auth.ts';
import { replacePassword } from './reset-links.ts';

const origin = 'https://notes.example.com';

type Row = Record<string, unknown>;

/** Two accounts with a password sign-in, and the reset links that they get. */
function installation() {
  const now = new Date();
  const person = (id: string): Row => ({
    id,
    email: `${id}@example.com`,
    emailVerified: true,
    name: id,
    createdAt: now,
    updatedAt: now,
  });
  const tables: Record<string, Row[]> = {
    user: [person('ann'), person('bea')],
    session: [],
    account: ['ann', 'bea'].map((id) => ({
      id: `account-${id}`,
      userId: id,
      providerId: 'credential',
      accountId: id,
      password: 'hash',
      createdAt: now,
      updatedAt: now,
    })),
    verification: [],
  };
  const tokens: string[] = [];
  const auth = betterAuth({
    baseURL: origin,
    basePath: '/api/auth',
    secret: 'a-test-secret-that-is-long-enough-for-better-auth',
    telemetry: { enabled: false },
    logger: { disabled: true },
    database: memoryAdapter(tables),
    databaseHooks: identityDatabaseHooks({
      sessionAllowed: () => Promise.resolve(true),
    }),
    emailAndPassword: {
      enabled: true,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ token }) => {
        tokens.push(token);
        return Promise.resolve();
      },
    },
  });
  const post = async (path: string, body: Row): Promise<number> =>
    (
      await auth.handler(
        new Request(`${origin}/api/auth${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin },
          body: JSON.stringify(body),
        }),
      )
    ).status;
  return {
    auth,
    tables,
    ask: async (id: string): Promise<string> => {
      await post('/request-password-reset', { email: `${id}@example.com` });
      const token = tokens.at(-1);
      assert.ok(token !== undefined);
      return token;
    },
    use: (token: string): Promise<number> =>
      post('/reset-password', { token, newPassword: 'A long word for a test' }),
  };
}

await test('a used reset link leaves the links of other accounts', async () => {
  const { ask, use, tables } = installation();
  const first = await ask('ann');
  const second = await ask('ann');
  const third = await ask('ann');
  const other = await ask('bea');
  tables.verification?.push({
    id: 'other-kind',
    identifier: 'another-check:1',
    value: 'ann',
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  assert.equal(await use(second), 200);
  assert.equal(await use(first), 400);
  assert.equal(await use(second), 400);
  assert.equal(await use(third), 400);
  assert.deepEqual(
    tables.verification?.map((row) => row.identifier).sort(),
    ['another-check:1', `reset-password:${other}`].sort(),
  );
  assert.equal(await use(other), 200);
  assert.equal(await use(await ask('ann')), 200);
});

await test('an expired or unknown link changes no other link', async () => {
  const { ask, use, tables } = installation();
  const old = await ask('ann');
  const open = await ask('ann');
  const row = tables.verification?.find(
    (each) => each.identifier === `reset-password:${old}`,
  );
  assert.ok(row !== undefined);
  row.expiresAt = new Date(Date.now() - 1000);
  assert.equal(await use(old), 400);
  assert.equal(await use('unknown'), 400);
  assert.equal(await use(open), 200);
});

await test('a new password from the server command leaves the links of other accounts', async () => {
  const { auth, ask, use, tables } = installation();
  const link = await ask('ann');
  const other = await ask('bea');
  await replacePassword(auth, 'ann', 'new hash');
  assert.deepEqual(
    tables.account?.map((row) => row.password),
    ['new hash', 'hash'],
  );
  assert.equal(await use(link), 400);
  assert.equal(await use(other), 200);
});
