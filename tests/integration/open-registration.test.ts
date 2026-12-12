/**
 * Open registration with a verified address, through the served composition
 * (record 0114).
 *
 * The server sends every message to a transport of this test, so each check
 * reads what an address receives: the verification link, the message to the
 * owner of a known address, or nothing over the limit. Each check also reads
 * what a person gets: the status, the body, and whether a sign-in works.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  acceptLegalDocuments,
  configureClient,
  createOwner,
  getAccount,
  getSetupStatus,
  getSignUpChallenge,
  listWorkspaces,
  signInWithPassword,
  signUpAccount,
  startWorkspaceImport,
  updateInstallation,
  updateLegalDocument,
  verifyAddress,
} from '@tidynotebook/api-client';
import {
  defaultAccountLimitBytes,
  leadingZeroBits,
  proofInput,
} from '@tidynotebook/core';
import {
  createApp,
  createAuth,
  createVerificationTokens,
  loadServerConfig,
  type MailMessage,
} from '@tidynotebook/server';
import {
  authRole,
  createDocumentService,
  createTestDatabase,
  dropTestDatabase,
  openIdentityStore,
  poolSizes,
  runMigrations,
  runtimeRole,
  testAuthPassword,
  testRuntimePassword,
  withCredentials,
} from '@tidynotebook/storage-server';
import {
  createDisposableDatabase,
  openSession,
  testServerUrl,
} from './support/database.ts';
import {
  migrationsBefore,
  registerFirstAccountOfEarlierRelease,
  writeIssuerAccount,
} from './support/earlier-schema.ts';

function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

function problemCode(error: unknown): unknown {
  return memberOf(error, 'code');
}

/** One member of an unknown value, without asserting its shape. */
function memberOf(value: unknown, key: string): unknown {
  if (value === null || typeof value !== 'object') return undefined;
  return Object.fromEntries(Object.entries(value))[key];
}

function cookieHeader(values: readonly string[]): string {
  return values
    .map((value) => (value.split(';')[0] ?? '').trim())
    .filter((value) => value !== '' && !value.endsWith('='))
    .join('; ');
}

/** The environment of a server over one database. */
function environment(
  runtimeUrl: string,
  authUrl: string,
  storageRoot: string,
): Record<string, string> {
  return {
    TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
    TIDYNOTEBOOK_DATABASE_URL: runtimeUrl,
    TIDYNOTEBOOK_AUTH_DATABASE_URL: authUrl,
    TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
    TIDYNOTEBOOK_AUTH_SECRET: 'open-registration-test-secret-0123456789',
    TIDYNOTEBOOK_LOG_LEVEL: 'silent',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
    TIDYNOTEBOOK_RATE_LIMIT_MAX: '10000',
    TIDYNOTEBOOK_BREACH_CHECK: 'off',
    // The least difficulty, so each sign-up of this test costs little.
    TIDYNOTEBOOK_SIGNUP_DIFFICULTY: '8',
  };
}

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'tidynotebook-open-test-'));
const config = loadServerConfig({
  ...environment(database.runtimeUrl, database.authUrl, storageRoot),
  TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES: '10000000000',
  TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: '1209600',
  TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '30d',
  TIDYNOTEBOOK_NEW_ACCOUNT_TEXT_LIMIT_BYTES: '2000000000',
  TIDYNOTEBOOK_NEW_ACCOUNT_PUBLISHED_TRANSFER_LIMIT_BYTES: '10000000000',
  TIDYNOTEBOOK_NEW_ACCOUNT_DOWNLOAD_LIMIT_BYTES: '20000000000',
  TIDYNOTEBOOK_NEW_ACCOUNT_TEAMS: 'false',
  TIDYNOTEBOOK_NEW_ACCOUNT_COLLABORATION: 'false',
});
const sent: MailMessage[] = [];
let mailRefuses = false;
const app = await createApp(config, {
  mail: {
    send: (message) => {
      if (mailRefuses)
        return Promise.reject(new Error('The test mail server refused.'));
      sent.push(message);
      return Promise.resolve();
    },
  },
});
await app.listen({ host: '127.0.0.1', port: 0 });
const address: string | AddressInfo | null = app.server.address();
if (address === null || typeof address === 'string')
  throw new Error('The test server did not bind a TCP port.');
configureClient(`http://127.0.0.1:${String(address.port)}`, undefined);
const origin = { origin: 'http://127.0.0.1' };

const ownerEmail = 'owner@notes.invalid';
const ownerPassword = 'owner-password-123456';
const created = await createOwner({
  headers: origin,
  body: { email: ownerEmail, password: ownerPassword },
});
assert.equal(responseOf(created.response).status, 201);
const owner = {
  ...origin,
  cookie: cookieHeader(responseOf(created.response).headers.getSetCookie()),
};

/** Sets the registration policy as the operator of the database would. */
async function setPolicy(policy: 'open' | 'invitation'): Promise<void> {
  const session = await openSession(database.migrationUrl);
  try {
    await session.query(
      'update installation_settings set registration_policy = $1',
      [policy],
    );
  } finally {
    await session.close();
  }
}

/** The messages that one address received. */
/**
 * The messages of one address, once no new one came for a short time. A
 * sign-up sends its message after its answer.
 */
async function mailsTo(email: string): Promise<MailMessage[]> {
  const deadline = Date.now() + 5000;
  let seen = -1;
  let stableSince = Date.now();
  for (;;) {
    const current = sent.filter((message) => message.to === email);
    if (current.length !== seen) {
      seen = current.length;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= 100 || Date.now() >= deadline)
      return current;
    await delay(10);
  }
}

/** The token of the last verification link that one address received. */
async function lastToken(email: string): Promise<string> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const link = (await mailsTo(email))
      .flatMap((message) => message.text.split('\n'))
      .filter((line) => line.startsWith('http://127.0.0.1/verify#'))
      .at(-1);
    if (link !== undefined) return new URL(link).hash.slice(1);
    assert.ok(Date.now() < deadline, `no verification link reached ${email}`);
  }
}

/** Whether a sign-in with one address and password starts a session. */
async function signsIn(email: string, password: string): Promise<boolean> {
  const signed = await signInWithPassword({
    headers: origin,
    body: { email, password },
  });
  return responseOf(signed.response).status === 200;
}

/** Solves one challenge the way a browser does. */
function solve(value: string, difficulty: number): string {
  for (let counter = 0; ; counter += 1) {
    const solution = counter.toString(36);
    const digest = createHash('sha256')
      .update(proofInput(value, solution))
      .digest();
    if (leadingZeroBits(digest) >= difficulty) return solution;
  }
}

/** A proof of work for one sign-up (record 0115). */
async function proof(): Promise<{ challenge: string; solution: string }> {
  const issued = await getSignUpChallenge({ headers: origin });
  assert.ok(issued.data !== undefined, JSON.stringify(issued.error));
  return {
    challenge: issued.data.challenge,
    solution: solve(issued.data.value, issued.data.difficulty),
  };
}

async function signUp(email: string, password: string) {
  return signUpAccount({
    headers: origin,
    body: { email, password, proof: await proof() },
  });
}

await test('a sign-up is refused while the policy is not open', async () => {
  const status = await getSetupStatus();
  assert.equal(status.data?.openRegistration, false);
  const closed = await getSignUpChallenge({ headers: origin });
  assert.equal(responseOf(closed.response).status, 403);
  assert.equal(problemCode(closed.error), 'registration_closed');
  const refused = await signUpAccount({
    headers: origin,
    body: {
      email: 'early@notes.invalid',
      password: 'early-password-12345',
      proof: { challenge: 'v1.a.8.1.b', solution: '0' },
    },
  });
  assert.equal(responseOf(refused.response).status, 403);
  assert.equal(problemCode(refused.error), 'registration_closed');
  assert.equal((await mailsTo('early@notes.invalid')).length, 0);
  await setPolicy('open');
  assert.equal((await getSetupStatus()).data?.openRegistration, true);
});

await test('address verification can finish after an auth database write fails', async (t) => {
  const email = `verify-db-outage-${randomUUID()}@notes.invalid`;
  const password = 'verify-db-outage-password-123456';
  assert.equal(
    responseOf((await signUp(email, password)).response).status,
    202,
  );
  const token = await lastToken(email);
  const query: unknown = Reflect.get(pg.Pool.prototype, 'query');
  assert.ok(typeof query === 'function');
  let failed = false;
  const stopped = t.mock.method(
    pg.Pool.prototype,
    'query',
    function (this: pg.Pool, ...args: unknown[]) {
      const sql = memberOf(args[0], 'text');
      if (typeof sql === 'string' && sql.startsWith('update "auth_user"')) {
        failed = true;
        throw Object.assign(new Error('Test connection stopped.'), {
          code: '57P01',
        });
      }
      return Reflect.apply(query, this, args);
    },
  );
  const result = await verifyAddress({
    headers: origin,
    body: { token, password },
  });
  assert.equal(failed, true);
  assert.equal(responseOf(result.response).status, 503);
  assert.equal(problemCode(result.error), 'storage_unavailable');
  stopped.mock.restore();
  assert.deepEqual(
    (await verifyAddress({ headers: origin, body: { token, password } })).data,
    { email },
  );
  assert.equal(await signsIn(email, password), true);
});

await test('sign-up keeps the first verification link if the continuation proof write fails', async (t) => {
  const email = `proof-db-outage-${randomUUID()}@notes.invalid`;
  const password = 'proof-db-outage-password-123456';
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let failed = false;
  const stopped = t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = memberOf(args[0], 'text');
      const values = args[1];
      if (
        typeof sql === 'string' &&
        sql.startsWith('insert into "auth_verification"') &&
        Array.isArray(values) &&
        values.some(
          (value: unknown) =>
            typeof value === 'string' &&
            value.startsWith('notesapp-registration:'),
        )
      ) {
        failed = true;
        throw Object.assign(new Error('Test connection stopped.'), {
          code: '57P01',
        });
      }
      return Reflect.apply(query, this, args);
    },
  );
  const first = await signUp(email, password);
  assert.equal(failed, true);
  assert.equal(responseOf(first.response).status, 202);
  assert.deepEqual(first.data, { accepted: true });
  assert.deepEqual(responseOf(first.response).headers.getSetCookie(), []);
  assert.equal((await mailsTo(email)).length, 1);
  stopped.mock.restore();
  const verified = await verifyAddress({
    headers: origin,
    body: { token: await lastToken(email), password },
  });
  assert.deepEqual(verified.data, { email });
  assert.equal(await signsIn(email, password), true);
});

await test('sign-up returns 503 if storage fails before creating the pending identity', async (t) => {
  const email = `pending-db-outage-${randomUUID()}@notes.invalid`;
  const password = 'pending-db-outage-password-123456';
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let failed = false;
  const stopped = t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = memberOf(args[0], 'text');
      if (
        typeof sql === 'string' &&
        sql.startsWith('insert into "auth_user"')
      ) {
        failed = true;
        throw Object.assign(new Error('Test connection stopped.'), {
          code: '57P01',
        });
      }
      return Reflect.apply(query, this, args);
    },
  );
  const refused = await signUp(email, password);
  assert.equal(failed, true);
  assert.equal(responseOf(refused.response).status, 503);
  assert.equal(problemCode(refused.error), 'storage_unavailable');
  assert.equal((await mailsTo(email)).length, 0);
  stopped.mock.restore();
  const retried = await signUp(email, password);
  assert.equal(responseOf(retried.response).status, 202);
  assert.equal((await mailsTo(email)).length, 1);
});

await test('import starts that fill their lock pool leave a connection for a sign-up challenge', async () => {
  const account = (await getAccount({ headers: owner })).data;
  const workspace = (await listWorkspaces({ headers: owner })).data
    ?.workspaces[0];
  assert.ok(account);
  assert.ok(workspace);
  const held = await openSession(database.migrationUrl);
  let imports: Promise<PromiseSettledResult<number>[]> | undefined;
  try {
    await held.query('select pg_advisory_lock(hashtext($1)::bigint)', [
      `notesapp:serial:import-start:${account.accountId}`,
    ]);
    imports = Promise.allSettled(
      Array.from(
        { length: poolSizes.importLocks },
        async () =>
          responseOf(
            (
              await startWorkspaceImport({
                headers: owner,
                path: { workspaceId: workspace.workspaceId },
                body: { size: 100 },
                signal: AbortSignal.timeout(12_000),
              })
            ).response,
          ).status,
      ),
    );
    const deadline = performance.now() + 5000;
    for (;;) {
      const [row] = await held.query<{
        waiting: number;
      }>(`select count(*)::int as waiting
        from pg_locks where locktype = 'advisory' and not granted
          and database = (select oid from pg_database where datname = current_database())
          and pg_backend_pid() = any(pg_blocking_pids(pid))`);
      if (row?.waiting === poolSizes.importLocks) break;
      assert.ok(
        performance.now() < deadline,
        'the imports did not wait for the lock',
      );
      await delay(10);
    }
    const challenge = await getSignUpChallenge({ headers: origin });
    assert.equal(responseOf(challenge.response).status, 200);
    assert.ok(challenge.data?.challenge);
  } finally {
    await held.close();
    await imports;
  }
  for (const result of (await imports) ?? []) {
    if (result.status === 'rejected') throw result.reason;
    assert.equal(result.value, 201);
  }
});

await test('a known and a new address get the same status and body', async () => {
  const fresh = `fresh-${randomUUID()}@notes.invalid`;
  const known = await signUp(ownerEmail, 'another-password-12345');
  const unknown = await signUp(fresh, 'fresh-password-123456');
  assert.equal(responseOf(known.response).status, 202);
  assert.equal(responseOf(unknown.response).status, 202);
  assert.deepEqual(known.data, unknown.data);
  assert.deepEqual(known.data, { accepted: true });
  // The owner of the known address reads about the attempt, and the new
  // address gets its link.
  const [notice] = await mailsTo(ownerEmail);
  assert.ok(
    notice?.text.includes(
      'Your existing Tidy Notebook account did not change.',
    ),
  );
  assert.ok(!notice?.text.includes('/verify#'));
  await lastToken(fresh);
  // The known account keeps its password.
  assert.equal(await signsIn(ownerEmail, ownerPassword), true);
  assert.equal(await signsIn(ownerEmail, 'another-password-12345'), false);
});

await test('another spelling of the mailbox of an account makes no account', async () => {
  const id = randomUUID().replaceAll('-', '');
  const existing = `jane.${id}@gmail.com`;
  const password = 'canonical-password-12345';
  assert.equal(
    responseOf((await signUp(existing, password)).response).status,
    202,
  );
  const verified = await verifyAddress({
    headers: origin,
    body: { token: await lastToken(existing), password },
  });
  assert.equal(verified.error, undefined, JSON.stringify(verified.error));
  const before = (await mailsTo(existing)).length;
  // Gmail ignores the dots and the plus tag, and googlemail is Gmail.
  const variant = `Jane${id}+trial@googlemail.com`;
  const fresh = `fresh-${randomUUID()}@notes.invalid`;
  const taken = await signUp(variant, 'variant-password-123456');
  const unknown = await signUp(fresh, 'fresh-password-123456');
  assert.equal(responseOf(taken.response).status, 202);
  assert.deepEqual(taken.data, unknown.data);
  // The message goes to the address of the account, which is the same
  // mailbox, and the spelling of the sign-up gets no link.
  const notices = await mailsTo(existing);
  assert.equal(notices.length, before + 1);
  assert.ok(
    notices
      .at(-1)
      ?.text.includes('Your existing Tidy Notebook account did not change.'),
  );
  assert.equal((await mailsTo(variant.toLowerCase())).length, 0);
  assert.equal(await signsIn(variant, 'variant-password-123456'), false);
  // The account keeps its address and its password.
  assert.equal(await signsIn(existing, password), true);
});

await test('a pending sign-up does not hold the mailbox of another spelling', async () => {
  const id = randomUUID().replaceAll('-', '');
  const pending = `p.${id}@gmail.com`;
  assert.equal(
    responseOf((await signUp(pending, 'pending-password-123456')).response)
      .status,
    202,
  );
  const other = `p${id}@gmail.com`;
  assert.equal(
    responseOf((await signUp(other, 'other-password-1234567')).response).status,
    202,
  );
  await lastToken(other);
});

await test('a pending account cannot sign in, and its link makes the account', async () => {
  const email = `pending-${randomUUID()}@notes.invalid`;
  const password = 'pending-password-12345';
  assert.equal(
    responseOf((await signUp(email, password)).response).status,
    202,
  );
  const pending = await signInWithPassword({
    headers: origin,
    body: { email, password },
  });
  // The refusal names what the person can do: open the link of the message.
  assert.equal(responseOf(pending.response).status, 403);
  assert.equal(problemCode(pending.error), 'address_unverified');
  // Another browser than the sign-up sets a new password first.
  const asked = await verifyAddress({
    headers: origin,
    body: { token: await lastToken(email) },
  });
  assert.equal(responseOf(asked.response).status, 409);
  assert.equal(problemCode(asked.error), 'verification_password_required');
  assert.equal(
    responseOf(
      (await signInWithPassword({ headers: origin, body: { email, password } }))
        .response,
    ).status,
    403,
  );
  const verified = await verifyAddress({
    headers: origin,
    body: { token: await lastToken(email), password },
  });
  assert.equal(verified.error, undefined, JSON.stringify(verified.error));
  assert.deepEqual(verified.data, { email });
  // A second use of the link answers the same account and makes nothing.
  const again = await verifyAddress({
    headers: origin,
    body: { token: await lastToken(email) },
  });
  assert.deepEqual(again.data, { email });
  const signed = await signInWithPassword({
    headers: origin,
    body: { email, password },
  });
  assert.equal(responseOf(signed.response).status, 200);
  const account = await getAccount({
    headers: {
      ...origin,
      cookie: cookieHeader(responseOf(signed.response).headers.getSetCookie()),
    },
  });
  assert.equal(account.data?.email, email);
  assert.equal(account.data?.installationRole, 'member');
  assert.equal(account.data?.controls.trialState, 'active');
  assert.ok(account.data?.controls.trialEndsAt);
  assert.equal(account.data?.controls.textLimitBytes, 2000000000);
  assert.equal(account.data?.controls.publishedTransferLimitBytes, 10000000000);
  assert.equal(account.data?.controls.downloadLimitBytes, 20000000000);
  assert.deepEqual(account.data?.controls.features, {
    teams: false,
    collaboration: false,
  });
  const setup = await openSession(database.migrationUrl);
  try {
    const timing = await setup.query<{ access: string; removal: string }>(
      `select extract(epoch from trial_ends_at-created_at)::bigint::text as access,
         extract(epoch from trial_removal_at-created_at)::bigint::text as removal
       from accounts where id=$1`,
      [account.data.accountId],
    );
    assert.deepEqual(timing[0], { access: '1209600', removal: '2592000' });
  } finally {
    await setup.close();
  }

  assert.equal(account.data?.storage.limitBytes, 10000000000);
});

await test('a second sign-up for a pending address replaces it and its password', async () => {
  const email = `taken-${randomUUID()}@notes.invalid`;
  await signUp(email, 'stranger-password-1234');
  const strangerToken = await lastToken(email);
  await signUp(email, 'owner-of-address-12345');
  const ownerToken = await lastToken(email);
  assert.notEqual(strangerToken, ownerToken);
  // The link of the first sign-up opens nothing now.
  const stale = await verifyAddress({
    headers: origin,
    body: { token: strangerToken },
  });
  assert.equal(responseOf(stale.response).status, 403);
  assert.equal(problemCode(stale.error), 'verification_invalid');
  const verified = await verifyAddress({
    headers: origin,
    body: { token: ownerToken, password: 'owner-of-address-12345' },
  });
  assert.equal(responseOf(verified.response).status, 200);
  assert.equal(await signsIn(email, 'stranger-password-1234'), false);
  assert.equal(await signsIn(email, 'owner-of-address-12345'), true);
});

await test('a link opened in another browser sets the password of the account', async () => {
  const email = `other-browser-${randomUUID()}@notes.invalid`;
  const signUpPassword = 'sign-up-chosen-password-123';
  const linkPassword = 'link-chosen-password-1234567';
  await signUp(email, signUpPassword);
  const token = await lastToken(email);
  const asked = await verifyAddress({ headers: origin, body: { token } });
  assert.equal(responseOf(asked.response).status, 409);
  assert.equal(problemCode(asked.error), 'verification_password_required');
  const verified = await verifyAddress({
    headers: origin,
    body: { token, password: linkPassword },
  });
  assert.deepEqual(verified.data, { email });
  assert.equal(await signsIn(email, signUpPassword), false);
  assert.equal(await signsIn(email, linkPassword), true);
});

await test('a password that sign-in would refuse as too long is asked again', async () => {
  const email = `long-${randomUUID()}@notes.invalid`;
  await signUp(email, 'sign-up-chosen-password-123');
  const token = await lastToken(email);
  // 300 characters outside the basic plane: 300 code points, 600 UTF-16 units.
  const asked = await verifyAddress({
    headers: origin,
    body: { token, password: '\u{1F600}'.repeat(300) },
  });
  assert.equal(responseOf(asked.response).status, 409);
  assert.equal(problemCode(asked.error), 'verification_password_required');
  // The handler, not the contract, refuses a password of the wrong length, so
  // every length gets the same answer as no password.
  for (const password of ['a'.repeat(14), 'a'.repeat(513), 'a'.repeat(5000)]) {
    const refused = await verifyAddress({
      headers: origin,
      body: { token, password },
    });
    assert.equal(responseOf(refused.response).status, 409);
    assert.equal(problemCode(refused.error), 'verification_password_required');
  }
  const verified = await verifyAddress({
    headers: origin,
    body: { token, password: 'link-chosen-password-1234567' },
  });
  assert.deepEqual(verified.data, { email });
});

await test('a sign-up password of the wrong length gets one answer for every address', async () => {
  const known = `long-known-${randomUUID()}@notes.invalid`;
  await signUp(known, 'sign-up-chosen-password-123');
  assert.deepEqual(
    (
      await verifyAddress({
        headers: origin,
        body: {
          token: await lastToken(known),
          password: 'link-chosen-password-1234567',
        },
      })
    ).data,
    { email: known },
  );
  const fresh = `long-new-${randomUUID()}@notes.invalid`;
  const before = sent.length;
  // 300 characters outside the basic plane pass the contract and are too long
  // for the library.
  const answers = await Promise.all(
    [known, fresh].map(async (email) => {
      const taken = await signUp(email, '\u{1F600}'.repeat(300));
      return {
        status: responseOf(taken.response).status,
        code: problemCode(taken.error),
      };
    }),
  );
  assert.deepEqual(answers[0], answers[1]);
  assert.equal(answers[0]?.status, 400);
  assert.equal(sent.length, before);
});

await test('a used challenge makes no second account, and a forged one none', async () => {
  const used = await proof();
  const first = `first-${randomUUID()}@notes.invalid`;
  const second = `second-${randomUUID()}@notes.invalid`;
  const once = await signUpAccount({
    headers: origin,
    body: { email: first, password: 'first-password-123456', proof: used },
  });
  assert.equal(responseOf(once.response).status, 202);
  const twice = await signUpAccount({
    headers: origin,
    body: { email: second, password: 'second-password-12345', proof: used },
  });
  assert.equal(responseOf(twice.response).status, 403);
  assert.equal(problemCode(twice.error), 'proof_invalid');
  assert.equal((await mailsTo(second)).length, 0);
  const issued = await getSignUpChallenge({ headers: origin });
  const value = issued.data?.value ?? '';
  // The same solution under a challenge that this server did not sign.
  const forged = (issued.data?.challenge ?? '').replace(/\.[^.]+$/, '.AAAA');
  const refused = await signUpAccount({
    headers: origin,
    body: {
      email: second,
      password: 'second-password-12345',
      proof: { challenge: forged, solution: solve(value, 8) },
    },
  });
  assert.equal(problemCode(refused.error), 'proof_invalid');
  assert.equal((await mailsTo(second)).length, 0);
});

await test('a forged or unknown link opens nothing', async () => {
  for (const token of ['v1.abc.123.def', 'nothing', 'A'.repeat(64)]) {
    const refused = await verifyAddress({ headers: origin, body: { token } });
    assert.equal(responseOf(refused.response).status, 403, token);
    assert.equal(problemCode(refused.error), 'verification_invalid', token);
  }
});

await test('one address takes at most three messages in an hour', async () => {
  const email = `flood-${randomUUID()}@notes.invalid`;
  for (let index = 0; index < 6; index += 1)
    assert.equal(
      responseOf(
        (await signUp(email, `flood-password-${String(index)}0000`)).response,
      ).status,
      202,
    );
  assert.equal((await mailsTo(email)).length, 3);
});

await test('the hourly run removes a pending account that nobody verified', async () => {
  const email = `expired-${randomUUID()}@notes.invalid`;
  await signUp(email, 'expired-password-12345');
  const identity = openIdentityStore(database.runtimeUrl, { poolSize: 1 });
  const session = await openSession(database.migrationUrl);
  try {
    const users = (): Promise<{ email: string }[]> =>
      session.query<{ email: string }>(
        'select email from auth_user where email = $1',
        [email],
      );
    assert.equal((await users()).length, 1);
    // A cutoff before the sign-up keeps it.
    await identity.removePendingIdentities(new Date(Date.now() - 3_600_000));
    assert.equal((await users()).length, 1);
    const removed = await identity.removePendingIdentities(
      new Date(Date.now() + 1000),
    );
    assert.ok(removed >= 1);
    assert.equal((await users()).length, 0);
    // A verified account is never removed.
    const kept = await session.query<{ email: string }>(
      'select email from auth_user where email = $1',
      [ownerEmail],
    );
    assert.equal(kept.length, 1);
  } finally {
    await session.close();
    await identity.close();
  }
});

await test('the open policy needs every part it names', async () => {
  // This installation has mail and no legal documents, so an administrator
  // cannot open it (record 0114).
  await setPolicy('invitation');
  const refused = await updateInstallation({
    headers: owner,
    body: { registrationPolicy: 'open' },
  });
  assert.equal(responseOf(refused.response).status, 422);
  assert.equal(problemCode(refused.error), 'open_registration_unavailable');
  assert.deepEqual(memberOf(refused.error, 'missing'), ['legal-documents']);
});

await test('the open policy opens with no published origin', async () => {
  // Record 0191: mail and the legal documents are enough. This server names
  // no published origin, so the application origin serves the reader path.
  assert.ok(
    config.servedOrigins.every((served) => served.role === 'application'),
  );
  for (const [document, version] of [
    ['terms', 't1'],
    ['privacy', 'p1'],
  ] as const) {
    const stored = await updateLegalDocument({
      headers: owner,
      path: { document },
      body: {
        kind: 'address',
        url: `https://example.test/${document}`,
        version,
      },
    });
    assert.equal(responseOf(stored.response).status, 200);
  }
  // The administrator accepts the documents before any other setting.
  const accepted = await acceptLegalDocuments({
    headers: owner,
    body: { termsVersion: 't1', privacyVersion: 'p1' },
  });
  assert.equal(responseOf(accepted.response).status, 200);
  const opened = await updateInstallation({
    headers: owner,
    body: { registrationPolicy: 'open' },
  });
  assert.equal(
    responseOf(opened.response).status,
    200,
    JSON.stringify(opened.error),
  );
  assert.equal(opened.data?.registrationPolicy, 'open');
  assert.equal((await getSetupStatus()).data?.openRegistration, true);
  // A stranger signs up, opens the link, and signs in.
  const email = `stranger-${randomUUID()}@notes.invalid`;
  const password = 'stranger-password-12345';
  const asked = await signUpAccount({
    headers: origin,
    body: {
      email,
      password,
      proof: await proof(),
      consent: { termsVersion: 't1', privacyVersion: 'p1' },
    },
  });
  assert.equal(responseOf(asked.response).status, 202);
  const verified = await verifyAddress({
    headers: origin,
    body: { token: await lastToken(email), password },
  });
  assert.deepEqual(verified.data, { email });
  assert.equal(await signsIn(email, password), true);
});

await test('an upgraded installation still signs in its existing accounts', async () => {
  // Stop before this migration, and make an account the way the release
  // before it did: a sign-up that never proved its address.
  const earlier = await migrationsBefore('0016_pending_accounts');
  const serverUrl = testServerUrl();
  const name = `notesapp_test_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  const migrationUrl = await createTestDatabase(serverUrl, name);
  const root = await mkdtemp(join(tmpdir(), 'tidynotebook-upgrade-'));
  try {
    const run = {
      documents: createDocumentService(),
      databaseUrl: migrationUrl,
      runtimePassword: testRuntimePassword,
      authPassword: testAuthPassword,
    };
    await runMigrations({ ...run, migrationsFolder: earlier.folder });
    const upgraded = loadServerConfig(
      environment(
        withCredentials(migrationUrl, runtimeRole, testRuntimePassword),
        withCredentials(migrationUrl, authRole, testAuthPassword),
        root,
      ),
    );
    const identity = openIdentityStore(upgraded.databaseUrl, { poolSize: 1 });
    const auth = await createAuth(upgraded, {
      mail: null,
      allowSignUp: true,
      sessionAllowed: async (id) =>
        (await identity.sessionAccount(id)) !== null,
    });
    const owner = await openSession(migrationUrl);
    try {
      const email = 'kept@notes.invalid';
      const password = 'kept-password-1234567';
      // The library of this release no longer writes the issuer that this
      // schema needs, so the row is written as the release before it did.
      const userId = await writeIssuerAccount(owner, {
        email,
        passwordHash: await (await auth.auth.$context).password.hash(password),
        emailVerified: false,
      });
      const runtime = await openSession(upgraded.databaseUrl);
      try {
        const account = await registerFirstAccountOfEarlierRelease(
          runtime,
          userId,
          defaultAccountLimitBytes,
        );
        assert.ok(account !== null);
      } finally {
        await runtime.close();
      }
      const signIn = async (): Promise<number> => {
        const response: unknown = await auth.auth.api.signInEmail({
          body: { email, password },
          asResponse: true,
        });
        return response instanceof Response ? response.status : 0;
      };
      // Before the migration the address counts as unproved.
      assert.notEqual(await signIn(), 200);
      await runMigrations(run);
      assert.equal(await signIn(), 200);
    } finally {
      await owner.close();
      await auth.close();
      await identity.close();
    }
  } finally {
    await dropTestDatabase(serverUrl, name);
    await earlier.remove();
    await rm(root, { recursive: true, force: true });
  }
});

/** The legal documents were enabled by the earlier installation checks. */
async function signUpForContinuation(email: string, password: string) {
  const result = await signUpAccount({
    headers: origin,
    body: {
      email,
      password,
      proof: await proof(),
      consent: { termsVersion: 't1', privacyVersion: 'p1' },
    },
  });
  assert.equal(result.response?.status, 202, JSON.stringify(result.error));
  return result;
}

/** The account that an auth user of an address opens, or `null`. */
async function linkedAccount(email: string): Promise<string | null> {
  const db = await openSession(database.migrationUrl);
  try {
    const rows = await db.query<{ account: string | null }>(
      'select notesapp_account_of(id) as account from auth_user where email = $1',
      [email],
    );
    return rows[0]?.account ?? null;
  } finally {
    await db.close();
  }
}

/** The number of auth users of an address. */
async function authUsers(email: string): Promise<number> {
  const db = await openSession(database.migrationUrl);
  try {
    const rows = await db.query<{ count: string }>(
      'select count(*)::text as count from auth_user where email = $1',
      [email],
    );
    return Number(rows[0]?.count ?? '0');
  } finally {
    await db.close();
  }
}

/** Session count proves that a replay made no unused second session either. */
async function sessionCount(email: string): Promise<number> {
  const db = await openSession(database.migrationUrl);
  try {
    const result = await db.query<{ count: string }>(
      'select count(*)::text as count from auth_session s join auth_user u on u.id = s.user_id where u.email = $1',
      [email],
    );
    return Number(result[0]?.count ?? '-1');
  } finally {
    await db.close();
  }
}

/** The browser proofs that name the identity user of one address. */
async function continuationProofs(email: string): Promise<number> {
  const db = await openSession(database.migrationUrl);
  try {
    const result = await db.query<{ count: string }>(
      "select count(*)::text as count from auth_verification v join auth_user u on u.id = v.value where v.identifier like 'notesapp-registration:%' and u.email = $1",
      [email],
    );
    return Number(result[0]?.count ?? '-1');
  } finally {
    await db.close();
  }
}

await test('the signup browser continues once after verification without storing its password', async () => {
  await setPolicy('open');
  const email = `continue-${randomUUID()}@notes.invalid`;
  const signup = await signUpForContinuation(email, 'continue-password-123456');
  const proofCookies = responseOf(signup.response).headers.getSetCookie();
  assert.equal(proofCookies.length, 1);
  assert.match(proofCookies[0] ?? '', /HttpOnly/i);
  assert.match(proofCookies[0] ?? '', /SameSite=Lax/i);
  assert.match(proofCookies[0] ?? '', /Max-Age=900/i);
  const browser = { ...origin, cookie: cookieHeader(proofCookies) };
  assert.equal((await getAccount({ headers: browser })).response?.status, 401);
  assert.equal(await sessionCount(email), 0);
  const verified = await verifyAddress({
    headers: browser,
    body: { token: await lastToken(email) },
  });
  assert.deepEqual(verified.data, { email, signedIn: true });
  const sessionCookies = responseOf(verified.response).headers.getSetCookie();
  assert.ok(
    sessionCookies.some((cookie) => cookie.startsWith('notesapp_session=')),
  );
  const account = await getAccount({
    headers: { ...origin, cookie: cookieHeader(sessionCookies) },
  });
  assert.equal(account.data?.email, email);
  assert.equal(await sessionCount(email), 1);
  // Also models an interrupted first response: retaining only the old proof
  // cannot mint another session. Normal password sign-in stays available.
  const replay = await verifyAddress({
    headers: browser,
    body: { token: await lastToken(email) },
  });
  assert.deepEqual(replay.data, { email });
  assert.equal(await sessionCount(email), 1);
  assert.equal(await signsIn(email, 'continue-password-123456'), true);
});

await test('after another device sets the password, the sign-up browser gets no session', async () => {
  const email = `concurrent-${randomUUID()}@notes.invalid`;
  const signup = await signUpForContinuation(email, 'continue-password-123456');
  const browser = {
    ...origin,
    cookie: cookieHeader(responseOf(signup.response).headers.getSetCookie()),
  };
  const token = await lastToken(email);
  // A link on another device sets a new password, proves the address and
  // creates no session there.
  const otherDevice = await verifyAddress({
    headers: origin,
    body: { token, password: 'continue-password-123456' },
  });
  assert.deepEqual(otherDevice.data, { email });
  assert.equal(await sessionCount(email), 0);
  const results = await Promise.all([
    verifyAddress({ headers: browser, body: { token } }),
    verifyAddress({ headers: browser, body: { token } }),
  ]);
  assert.ok(results.every((result) => result.response?.status === 200));
  assert.ok(results.every((result) => result.data?.signedIn !== true));
  assert.equal(await sessionCount(email), 0);
  // The verification removed the proof of the sign-up browser.
  const db = await openSession(database.migrationUrl);
  try {
    const left = await db.query<{ count: string }>(
      "select count(*)::text as count from auth_verification where identifier like 'notesapp-registration:%' and value = (select id from auth_user where email = $1)",
      [email],
    );
    assert.equal(left[0]?.count, '0');
  } finally {
    await db.close();
  }
});

/** Holds the registration lock of one address until `release` runs. */
async function holdAddressLock(email: string) {
  const client = new pg.Client({ connectionString: database.migrationUrl });
  await client.connect();
  const key = `registration:${createHash('sha256').update(email.toLowerCase()).digest('hex')}`;
  await client.query(
    "select pg_advisory_lock(hashtext('notesapp:address-registration'), hashtext($1))",
    [key],
  );
  return {
    /** Waits until another session waits for an advisory lock. */
    waited: async () => {
      for (let round = 0; round < 200; round += 1) {
        const result = await client.query<{ waiting: string }>(
          "select count(*)::text as waiting from pg_locks where locktype = 'advisory' and not granted",
        );
        if (Number(result.rows[0]?.waiting ?? '0') > 0) return;
        await delay(25);
      }
      throw new Error('No request waited for the address lock.');
    },
    release: async () => {
      await client.end();
    },
  };
}

await test('a proof that expires while verification waits for the lock asks for a password', async () => {
  const email = `paused-${randomUUID()}@notes.invalid`;
  const signup = await signUpForContinuation(email, 'paused-password-123456');
  const browser = {
    ...origin,
    cookie: cookieHeader(responseOf(signup.response).headers.getSetCookie()),
  };
  const token = await lastToken(email);
  const lock = await holdAddressLock(email);
  let verification;
  try {
    verification = verifyAddress({ headers: browser, body: { token } });
    await lock.waited();
    const db = await openSession(database.migrationUrl);
    try {
      await db.query(
        "update auth_verification set expires_at = now() - interval '1 second' where identifier like 'notesapp-registration:%' and value = (select id from auth_user where email = $1)",
        [email],
      );
    } finally {
      await db.close();
    }
  } finally {
    await lock.release();
  }
  const answered = await verification;
  assert.equal(responseOf(answered.response).status, 409);
  assert.equal(problemCode(answered.error), 'verification_password_required');
  assert.equal(await sessionCount(email), 0);
  assert.equal(await linkedAccount(email), null);
  assert.equal(await signsIn(email, 'paused-password-123456'), false);
});

await test('a verification in the sign-up browser and one in another browser at once keep one password', async () => {
  for (let round = 0; round < 4; round += 1) {
    const email = `race-${String(round)}-${randomUUID()}@notes.invalid`;
    const signUpPassword = 'sign-up-chosen-password-123';
    const linkPassword = 'link-chosen-password-1234567';
    const signup = await signUpForContinuation(email, signUpPassword);
    const browser = {
      ...origin,
      cookie: cookieHeader(responseOf(signup.response).headers.getSetCookie()),
    };
    const token = await lastToken(email);
    const [own, other] = await Promise.all([
      verifyAddress({ headers: browser, body: { token } }),
      verifyAddress({
        headers: origin,
        body: { token, password: linkPassword },
      }),
    ]);
    assert.equal(own.response?.status, 200);
    assert.equal(other.response?.status, 200);
    const ownWon = own.data?.signedIn === true;
    // The later request changes nothing: one password signs in.
    assert.equal(await signsIn(email, signUpPassword), ownWon);
    assert.equal(await signsIn(email, linkPassword), !ownWon);
  }
});

await test('a sign-up for the address during its verification keeps the account whole', async () => {
  for (let round = 0; round < 4; round += 1) {
    const email = `race-signup-${String(round)}-${randomUUID()}@notes.invalid`;
    await signUpForContinuation(email, 'sign-up-chosen-password-123');
    const token = await lastToken(email);
    const linkPassword = 'link-chosen-password-1234567';
    const [verified] = await Promise.all([
      verifyAddress({
        headers: origin,
        body: { token, password: linkPassword },
      }),
      signUpForContinuation(email, 'second-sign-up-password-12'),
    ]);
    if (verified.response?.status === 200) {
      // The verification won, so the account exists and the second sign-up
      // only sent a message to the address.
      assert.equal(await signsIn(email, linkPassword), true);
      assert.equal(await signsIn(email, 'second-sign-up-password-12'), false);
    } else {
      // The second sign-up won and replaced the pending identity first.
      assert.equal(problemCode(verified.error), 'verification_invalid');
      assert.equal(await signsIn(email, linkPassword), false);
    }
  }
});

await test('concurrent first verification also creates only one session', async () => {
  const email = `first-concurrent-${randomUUID()}@notes.invalid`;
  const signup = await signUpForContinuation(email, 'continue-password-123456');
  const browser = {
    ...origin,
    cookie: cookieHeader(responseOf(signup.response).headers.getSetCookie()),
  };
  const token = await lastToken(email);
  const results = await Promise.all([
    verifyAddress({ headers: browser, body: { token } }),
    verifyAddress({ headers: browser, body: { token } }),
  ]);
  assert.ok(results.every((result) => result.response?.status === 200));
  assert.equal(
    results.filter((result) => result.data?.signedIn === true).length,
    1,
  );
  assert.equal(await sessionCount(email), 1);
});

await test('continuation is bound to the exact identity and a foreign link cannot consume it', async () => {
  const first = `bound-a-${randomUUID()}@notes.invalid`;
  const second = `bound-b-${randomUUID()}@notes.invalid`;
  const signup = await signUpForContinuation(first, 'continue-password-123456');
  const browser = {
    ...origin,
    cookie: cookieHeader(responseOf(signup.response).headers.getSetCookie()),
  };
  await signUpForContinuation(second, 'continue-password-123456');
  // The proof of another sign-up does not count as this browser.
  const foreign = await verifyAddress({
    headers: browser,
    body: { token: await lastToken(second) },
  });
  assert.equal(problemCode(foreign.error), 'verification_password_required');
  assert.equal(await sessionCount(second), 0);
  const own = await verifyAddress({
    headers: browser,
    body: { token: await lastToken(first) },
  });
  assert.deepEqual(own.data, { email: first, signedIn: true });
});

await test('an expired proof asks for a new password and requires password sign-in', async () => {
  const email = `expired-proof-${randomUUID()}@notes.invalid`;
  const signup = await signUpForContinuation(email, 'continue-password-123456');
  const browser = {
    ...origin,
    cookie: cookieHeader(responseOf(signup.response).headers.getSetCookie()),
  };
  const db = await openSession(database.migrationUrl);
  try {
    await db.query(
      "update auth_verification set expires_at = now() - interval '1 second' where identifier like 'notesapp-registration:%' and value = (select id from auth_user where email = $1)",
      [email],
    );
  } finally {
    await db.close();
  }
  const asked = await verifyAddress({
    headers: browser,
    body: { token: await lastToken(email) },
  });
  assert.equal(problemCode(asked.error), 'verification_password_required');
  const verified = await verifyAddress({
    headers: browser,
    body: {
      token: await lastToken(email),
      password: 'new-password-after-expiry',
    },
  });
  assert.deepEqual(verified.data, { email });
  assert.equal(await sessionCount(email), 0);
  assert.equal(await signsIn(email, 'new-password-after-expiry'), true);
  assert.equal(await signsIn(email, 'continue-password-123456'), false);
});

await test('verification never replaces an existing session and consumes the unused proof', async () => {
  const email = `existing-session-${randomUUID()}@notes.invalid`;
  const signup = await signUpForContinuation(email, 'continue-password-123456');
  const proof = cookieHeader(
    responseOf(signup.response).headers.getSetCookie(),
  );
  const verified = await verifyAddress({
    headers: { ...origin, cookie: `${owner.cookie}; ${proof}` },
    body: { token: await lastToken(email) },
  });
  assert.deepEqual(verified.data, { email });
  assert.equal((await getAccount({ headers: owner })).data?.email, ownerEmail);
  assert.equal(await sessionCount(email), 0);
  const replay = await verifyAddress({
    headers: { ...origin, cookie: proof },
    body: { token: await lastToken(email) },
  });
  assert.deepEqual(replay.data, { email });
  assert.equal(await sessionCount(email), 0);
});

await test('the normal disabled-account session hook also refuses automatic continuation', async () => {
  const email = `disabled-continue-${randomUUID()}@notes.invalid`;
  const signup = await signUpForContinuation(email, 'continue-password-123456');
  const browser = {
    ...origin,
    cookie: cookieHeader(responseOf(signup.response).headers.getSetCookie()),
  };
  const token = await lastToken(email);
  // The account is disabled as the verification makes it, so the browser of
  // the sign-up reaches the session step with a disabled account.
  const db = await openSession(database.migrationUrl);
  try {
    await db.query(`
      create function disable_new_account() returns trigger
      language plpgsql as $$
      begin
        new.state := 'disabled';
        return new;
      end;
      $$;
    `);
    await db.query(`
      create trigger disable_new_account before insert on accounts
      for each row execute function disable_new_account();
    `);
  } finally {
    await db.close();
  }
  let verified;
  try {
    verified = await verifyAddress({ headers: browser, body: { token } });
  } finally {
    const cleanup = await openSession(database.migrationUrl);
    try {
      await cleanup.query('drop trigger disable_new_account on accounts');
      await cleanup.query('drop function disable_new_account()');
    } finally {
      await cleanup.close();
    }
  }
  assert.deepEqual(verified.data, { email });
  // The proof is used up, so the continuation reached the session step, and
  // the session hook refused the disabled account there.
  assert.equal(await continuationProofs(email), 0);
  assert.equal(await sessionCount(email), 0);
  const replay = await verifyAddress({ headers: browser, body: { token } });
  assert.deepEqual(replay.data, { email });
  assert.equal(await sessionCount(email), 0);
});

await test('replacement and forged browser proofs cannot continue a different pending signup', async () => {
  const email = `replaced-proof-${randomUUID()}@notes.invalid`;
  const first = await signUpForContinuation(email, 'continue-password-123456');
  const oldToken = await lastToken(email);
  const oldBrowser = {
    ...origin,
    cookie: cookieHeader(responseOf(first.response).headers.getSetCookie()),
  };
  const replacement = await signUpForContinuation(
    email,
    'replacement-password-123456',
  );
  const token = await lastToken(email);
  assert.equal(
    (await verifyAddress({ headers: oldBrowser, body: { token: oldToken } }))
      .response?.status,
    403,
  );
  const wrongProof = await verifyAddress({
    headers: oldBrowser,
    body: { token },
  });
  assert.equal(problemCode(wrongProof.error), 'verification_password_required');
  assert.equal(await sessionCount(email), 0);
  const proof = cookieHeader(
    responseOf(replacement.response).headers.getSetCookie(),
  );
  const forged = await verifyAddress({
    headers: { ...origin, cookie: proof.replace(/=.+$/, '=' + 'A'.repeat(43)) },
    body: { token },
  });
  assert.equal(problemCode(forged.error), 'verification_password_required');
  assert.equal(await sessionCount(email), 0);
  const foreign = await verifyAddress({
    headers: { origin: 'https://foreign.example.test', cookie: proof },
    body: { token },
  });
  assert.equal(foreign.response?.status, 403);
  const verified = await verifyAddress({
    headers: { ...origin, cookie: proof },
    body: { token },
  });
  assert.deepEqual(verified.data, { email, signedIn: true });
});

await test('an expired verification link cannot use a valid browser continuation proof', async () => {
  const email = `expired-link-${randomUUID()}@notes.invalid`;
  const signup = await signUpForContinuation(email, 'continue-password-123456');
  const browser = {
    ...origin,
    cookie: cookieHeader(responseOf(signup.response).headers.getSetCookie()),
  };
  const token = await lastToken(email);
  const tokens = createVerificationTokens(config.authSecret);
  const claim = tokens.read(token, new Date());
  assert.ok(claim !== null);
  const expired = tokens.issue(
    claim.authUserId,
    new Date(Date.now() - 1000),
    claim.consent,
  );
  const refused = await verifyAddress({
    headers: browser,
    body: { token: expired },
  });
  assert.equal(refused.response?.status, 403);
  assert.equal(problemCode(refused.error), 'verification_invalid');
  assert.equal(await sessionCount(email), 0);
  const verified = await verifyAddress({ headers: browser, body: { token } });
  assert.deepEqual(verified.data, { email, signedIn: true });
});

await test('a known-account signup keeps equal cookie treatment but grants no continuation', async () => {
  const email = `known-proof-${randomUUID()}@notes.invalid`;
  await signUpForContinuation(email, 'continue-password-123456');
  const token = await lastToken(email);
  assert.deepEqual(
    (
      await verifyAddress({
        headers: origin,
        body: { token, password: 'continue-password-123456' },
      })
    ).data,
    { email },
  );
  const known = await signUpForContinuation(email, 'other-password-1234567');
  const cookies = responseOf(known.response).headers.getSetCookie();
  assert.equal(cookies.length, 1);
  assert.match(cookies[0] ?? '', /HttpOnly/i);
  assert.deepEqual(known.data, { accepted: true });
  const verified = await verifyAddress({
    headers: { ...origin, cookie: cookieHeader(cookies) },
    body: { token },
  });
  assert.deepEqual(verified.data, { email });
  assert.equal(await sessionCount(email), 0);
});

await test('production continuation cookies are secure and internal calls have no public route', async () => {
  const secure = await createAuth(
    loadServerConfig({
      ...environment(database.runtimeUrl, database.authUrl, storageRoot),
      TIDYNOTEBOOK_ORIGIN: 'https://notes.example.test',
    }),
    { mail: null, allowSignUp: false, sessionAllowed: async () => false },
  );
  try {
    const userId = randomUUID();
    const response = await secure.auth.api.beginRegistrationContinuation({
      headers: new Headers({ 'x-notesapp-pending-registration-user': userId }),
      asResponse: true,
    });
    const cookie = response.headers.getSetCookie().at(0) ?? '';
    // The prefix binds the cookie to this exact host, so a sibling host
    // cannot plant a proof.
    assert.match(cookie, /^__Host-/);
    assert.match(cookie, /; Path=\/(;|$)/i);
    assert.doesNotMatch(cookie, /; Domain=/i);
    assert.match(cookie, /; Secure/i);
    assert.match(cookie, /; HttpOnly/i);
    assert.match(cookie, /; SameSite=Lax/i);
    assert.match(cookie, /Max-Age=900/i);
    const [name = '', value = ''] = (cookie.split(';')[0] ?? '').split('=');
    const check = async (cookieName: string) =>
      secure.auth.api.checkRegistrationContinuation({
        headers: new Headers({
          cookie: `${cookieName}=${value}`,
          'x-notesapp-verified-registration-user': userId,
        }),
      });
    assert.deepEqual(await check(name), { matches: true });
    // A proof under the older cookie name counts as absent.
    assert.deepEqual(await check(name.replace(/^__Host-/, '__Secure-')), {
      matches: false,
    });
  } finally {
    await secure.close();
  }
  // The canonical origin is a loopback address, and a named host serves the
  // same installation over plain HTTP. The host of the request decides.
  const plain = await createAuth(
    loadServerConfig({
      ...environment(database.runtimeUrl, database.authUrl, storageRoot),
      TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
    }),
    { mail: null, allowSignUp: false, sessionAllowed: async () => false },
  );
  try {
    const userId = randomUUID();
    const begin = (host: string | null) =>
      plain.auth.api.beginRegistrationContinuation({
        headers: new Headers({
          'x-notesapp-pending-registration-user': userId,
          ...(host === null ? {} : { host }),
        }),
        asResponse: true,
      });
    for (const host of [
      'notes.example.test',
      'notes.example.test:8080',
      null,
    ]) {
      const response = await begin(host);
      // A named host over plain HTTP keeps no proof, so a link asks for a
      // password there.
      assert.equal(response.status, 200);
      assert.deepEqual(response.headers.getSetCookie(), [], String(host));
    }
    const local = await begin('127.0.0.1:8080');
    const cookie = local.headers.getSetCookie().at(0) ?? '';
    assert.match(cookie, /^notesapp\.registration_continuation=/);
    const pair = cookie.split(';')[0] ?? '';
    const check = (host: string) =>
      plain.auth.api.checkRegistrationContinuation({
        headers: new Headers({
          cookie: pair,
          host,
          'x-notesapp-verified-registration-user': userId,
        }),
      });
    assert.deepEqual(await check('127.0.0.1:8080'), { matches: true });
    assert.deepEqual(await check('notes.example.test'), { matches: false });
    assert.deepEqual(
      await plain.auth.api.completeRegistrationContinuation({
        headers: new Headers({
          cookie: pair,
          host: 'notes.example.test',
          'x-notesapp-verified-registration-user': userId,
        }),
      }),
      { signedIn: false },
    );
  } finally {
    await plain.close();
  }
  for (const path of [
    'beginRegistrationContinuation',
    'checkRegistrationContinuation',
    'completeRegistrationContinuation',
    'revokeRegistrationContinuation',
  ]) {
    const response = await app.inject({
      method: 'POST',
      url: `/api/auth/${path}`,
      headers: { ...origin, host: '127.0.0.1' },
      payload: {},
    });
    assert.equal(response.statusCode, 404);
  }
});

/** Fail only the optional proof store, inside this test's disposable database. */
async function failContinuationStorage(operation: 'INSERT' | 'DELETE') {
  const db = await openSession(database.migrationUrl);
  try {
    await db.query(`
      create function refuse_registration_continuation() returns trigger
      language plpgsql as $$
      begin
        raise exception 'test continuation storage failure'
          using errcode = '${operation === 'INSERT' ? 'P0001' : '57P01'}';
      end;
      $$;
    `);
    await db.query(`
      create trigger refuse_registration_continuation
      before ${operation} on auth_verification
      for each row
      when (${operation === 'INSERT' ? 'new' : 'old'}.identifier like 'notesapp-registration:%')
      execute function refuse_registration_continuation();
    `);
  } finally {
    await db.close();
  }
  return async () => {
    const cleanup = await openSession(database.migrationUrl);
    try {
      await cleanup.query(
        'drop trigger refuse_registration_continuation on auth_verification',
      );
      await cleanup.query('drop function refuse_registration_continuation()');
    } finally {
      await cleanup.close();
    }
  };
}

await test('signup still returns accepted when optional proof storage fails', async () => {
  const email = `begin-failed-${randomUUID()}@notes.invalid`;
  const password = 'continue-password-123456';
  const restore = await failContinuationStorage('INSERT');
  try {
    const signup = await signUpForContinuation(email, password);
    assert.deepEqual(signup.data, { accepted: true });
    assert.deepEqual(responseOf(signup.response).headers.getSetCookie(), []);
    assert.equal(await sessionCount(email), 0);
  } finally {
    await restore();
  }
  const verified = await verifyAddress({
    headers: origin,
    body: { token: await lastToken(email), password },
  });
  assert.equal(verified.response?.status, 200);
  assert.deepEqual(verified.data, { email });
  assert.equal(await signsIn(email, password), true);
});

await test('email verification succeeds without a session when optional proof consumption fails', async () => {
  const email = `complete-failed-${randomUUID()}@notes.invalid`;
  const password = 'continue-password-123456';
  const signup = await signUpForContinuation(email, password);
  const browser = {
    ...origin,
    cookie: cookieHeader(responseOf(signup.response).headers.getSetCookie()),
  };
  const restore = await failContinuationStorage('DELETE');
  try {
    const token = await lastToken(email);
    const verified = await verifyAddress({
      headers: browser,
      body: { token },
    });
    assert.equal(verified.response?.status, 200);
    assert.deepEqual(verified.data, { email });
    assert.deepEqual(responseOf(verified.response).headers.getSetCookie(), []);
    assert.equal(await sessionCount(email), 0);
    const repeated = await verifyAddress({ headers: browser, body: { token } });
    assert.equal(repeated.response?.status, 200);
    assert.deepEqual(repeated.data, { email });
  } finally {
    await restore();
  }
  assert.equal(await signsIn(email, password), true);
});

await test('an address that sign-in would refuse gets the common answer and no account', async () => {
  // The contract accepts a "!" in the local part. The sign-in of the library
  // does not, so such an account could never sign in.
  const email = `first!last-${randomUUID()}@notes.invalid`;
  const answered = await signUpAccount({
    headers: origin,
    body: {
      email,
      password: 'odd-address-password-1234',
      proof: await proof(),
      consent: { termsVersion: 't1', privacyVersion: 'p1' },
    },
  });
  assert.equal(responseOf(answered.response).status, 202);
  assert.equal((await mailsTo(email)).length, 0);
  assert.equal(await authUsers(email), 0);
});

await test('a display name that the contract refuses gets one answer for every address', async () => {
  const known = await signUpAccount({
    headers: origin,
    body: {
      email: ownerEmail,
      password: 'long-enough-password-1234',
      name: '',
      proof: await proof(),
    },
  });
  const fresh = `bad-name-${randomUUID()}@notes.invalid`;
  const unknown = await signUpAccount({
    headers: origin,
    body: {
      email: fresh,
      password: 'long-enough-password-1234',
      name: '',
      proof: await proof(),
    },
  });
  assert.equal(responseOf(known.response).status, 400);
  assert.equal(responseOf(unknown.response).status, 400);
  assert.equal(problemCode(known.error), problemCode(unknown.error));
  assert.deepEqual(
    memberOf(known.error, 'errors'),
    memberOf(unknown.error, 'errors'),
  );
  assert.equal((await mailsTo(fresh)).length, 0);
  assert.equal(await authUsers(fresh), 0);
});

await test('a display name that the storage cannot hold gets one answer for every address', async () => {
  const answer = async (email: string) =>
    signUpAccount({
      headers: origin,
      body: {
        email,
        password: 'long-enough-password-1234',
        name: 'Name\u0000',
        proof: await proof(),
        consent: { termsVersion: 't1', privacyVersion: 'p1' },
      },
    });
  const fresh = `nul-name-${randomUUID()}@notes.invalid`;
  const known = await answer(ownerEmail);
  const unknown = await answer(fresh);
  assert.equal(responseOf(known.response).status, 400);
  assert.equal(responseOf(unknown.response).status, 400);
  assert.deepEqual(
    memberOf(known.error, 'errors'),
    memberOf(unknown.error, 'errors'),
  );
  assert.equal(await authUsers(fresh), 0);
});

await test('a mail server that refuses changes no answer of a sign-up', async () => {
  const fresh = `mail-refused-${randomUUID()}@notes.invalid`;
  mailRefuses = true;
  try {
    const known = await signUpForContinuation(
      ownerEmail,
      'mail-refused-password-1234',
    );
    const unknown = await signUpForContinuation(
      fresh,
      'mail-refused-password-1234',
    );
    assert.deepEqual(known.data, unknown.data);
    // Both messages leave after the answers and fail there.
    await delay(200);
  } finally {
    mailRefuses = false;
  }
  assert.equal((await mailsTo(fresh)).length, 0);
  assert.equal(await authUsers(fresh), 1);
});

await test('a failed replacement keeps the link of the pending sign-up', async (t) => {
  const email = `replace-failed-${randomUUID()}@notes.invalid`;
  await signUpForContinuation(email, 'first-pending-password-1234');
  const first = await lastToken(email);
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  const stopped = t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = memberOf(args[0], 'text');
      if (
        typeof sql === 'string' &&
        sql.startsWith('insert into "auth_account"')
      )
        throw Object.assign(new Error('Test connection stopped.'), {
          code: '57P01',
        });
      return Reflect.apply(query, this, args);
    },
  );
  const refused = await signUpAccount({
    headers: origin,
    body: {
      email,
      password: 'second-pending-password-1234',
      proof: await proof(),
      consent: { termsVersion: 't1', privacyVersion: 'p1' },
    },
  });
  stopped.mock.restore();
  assert.equal(responseOf(refused.response).status, 503);
  assert.equal(await authUsers(email), 1);
  const verified = await verifyAddress({
    headers: origin,
    body: { token: first, password: 'link-chosen-password-12345' },
  });
  assert.deepEqual(verified.data, { email });
  assert.notEqual(await linkedAccount(email), null);
});

await test('a link that expires while verification waits for the lock makes no account', async () => {
  const email = `link-expired-${randomUUID()}@notes.invalid`;
  await signUpForContinuation(email, 'expiring-link-password-1234');
  const tokens = createVerificationTokens(config.authSecret);
  const claim = tokens.read(await lastToken(email), new Date());
  assert.ok(claim !== null);
  const token = tokens.issue(
    claim.authUserId,
    new Date(Date.now() + 2000),
    claim.consent,
  );
  const lock = await holdAddressLock(email);
  let verification;
  try {
    verification = verifyAddress({
      headers: origin,
      body: { token, password: 'link-chosen-password-12345' },
    });
    await lock.waited();
    await delay(3000);
  } finally {
    await lock.release();
  }
  const answered = await verification;
  assert.equal(problemCode(answered.error), 'verification_invalid');
  assert.equal(await linkedAccount(email), null);
});

await test('a failed password write leaves no pending user', async (t) => {
  const email = `credential-failed-${randomUUID()}@notes.invalid`;
  const password = 'credential-password-123456';
  const query: unknown = Reflect.get(pg.Client.prototype, 'query');
  assert.ok(typeof query === 'function');
  let failed = false;
  const stopped = t.mock.method(
    pg.Client.prototype,
    'query',
    function (this: pg.Client, ...args: unknown[]) {
      const sql = memberOf(args[0], 'text');
      if (
        typeof sql === 'string' &&
        sql.startsWith('insert into "auth_account"')
      ) {
        failed = true;
        throw Object.assign(new Error('Test connection stopped.'), {
          code: '57P01',
        });
      }
      return Reflect.apply(query, this, args);
    },
  );
  const refused = await signUpAccount({
    headers: origin,
    body: {
      email,
      password,
      proof: await proof(),
      consent: { termsVersion: 't1', privacyVersion: 'p1' },
    },
  });
  stopped.mock.restore();
  assert.equal(failed, true);
  assert.equal(responseOf(refused.response).status, 503);
  assert.equal((await mailsTo(email)).length, 0);
  assert.equal(await authUsers(email), 0);
  await signUpForContinuation(email, password);
  assert.equal(await authUsers(email), 1);
});

await test('the sign-up route reads the request host with the parser of the Host check', async () => {
  const served = await createApp(
    loadServerConfig({
      ...environment(database.runtimeUrl, database.authUrl, storageRoot),
      TIDYNOTEBOOK_ADDITIONAL_ORIGINS:
        'http://notes.example.test,http://localhost.',
    }),
    { mail: { send: () => Promise.resolve() } },
  );
  try {
    const signUpVia = async (host: string, from: string) => {
      const issued = await served.inject({
        method: 'GET',
        url: '/api/registrations/challenge',
        headers: { host, origin: from },
      });
      assert.equal(issued.statusCode, 200, host);
      const challenge = issued.json<{
        challenge: string;
        value: string;
        difficulty: number;
      }>();
      return served.inject({
        method: 'POST',
        url: '/api/registrations/open',
        headers: { host, origin: from, 'content-type': 'application/json' },
        payload: {
          email: `route-host-${randomUUID()}@notes.invalid`,
          password: 'route-host-password-1234',
          proof: {
            challenge: challenge.challenge,
            solution: solve(challenge.value, challenge.difficulty),
          },
          consent: { termsVersion: 't1', privacyVersion: 'p1' },
        },
      });
    };
    const continuation = (cookies: string | string[] | undefined) =>
      [cookies ?? []]
        .flat()
        .some((cookie) =>
          cookie.startsWith('notesapp.registration_continuation='),
        );
    for (const [host, from] of [
      ['127.0.0.1', 'http://127.0.0.1'],
      ['127.0.0.1:8080', 'http://127.0.0.1'],
      // A fully qualified loopback name keeps the cookie too.
      ['localhost.', 'http://localhost.'],
    ] as const) {
      const answered = await signUpVia(host, from);
      assert.equal(answered.statusCode, 202, host);
      assert.equal(continuation(answered.headers['set-cookie']), true, host);
    }
    for (const host of ['notes.example.test', 'NOTES.example.test']) {
      const answered = await signUpVia(host, 'http://notes.example.test');
      assert.equal(answered.statusCode, 202, host);
      assert.equal(continuation(answered.headers['set-cookie']), false, host);
    }
  } finally {
    await served.close();
  }
});

await test('a Turnstile check that is on refuses a sign-up without a passing token', async () => {
  const asked: { response: string; remoteip: string }[] = [];
  const mailed: MailMessage[] = [];
  const served = await createApp(
    loadServerConfig({
      ...environment(database.runtimeUrl, database.authUrl, storageRoot),
      TIDYNOTEBOOK_SIGNUP_TURNSTILE: 'on',
      TIDYNOTEBOOK_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
      TIDYNOTEBOOK_TURNSTILE_SECRET_KEY: 'turnstile-test-secret',
    }),
    {
      mail: {
        send: (message) => {
          mailed.push(message);
          return Promise.resolve();
        },
      },
      turnstileVerify: (query) => {
        asked.push({ response: query.response, remoteip: query.remoteip });
        return Promise.resolve({
          success: query.response === 'good-token',
          action: 'signup',
        });
      },
    },
  );
  try {
    const headers = { host: '127.0.0.1', origin: 'http://127.0.0.1' };
    const status = await served.inject({
      method: 'GET',
      url: '/api/setup',
      headers,
    });
    assert.equal(
      status.json<{ turnstileSiteKey: unknown }>().turnstileSiteKey,
      '1x00000000000000000000AA',
    );
    const signUpWith = async (email: string, token: string | null) => {
      const issued = await served.inject({
        method: 'GET',
        url: '/api/registrations/challenge',
        headers,
      });
      const challenge = issued.json<{
        challenge: string;
        value: string;
        difficulty: number;
      }>();
      return served.inject({
        method: 'POST',
        url: '/api/registrations/open',
        headers: { ...headers, 'content-type': 'application/json' },
        payload: {
          email,
          password: 'turnstile-password-12345',
          proof: {
            challenge: challenge.challenge,
            solution: solve(challenge.value, challenge.difficulty),
          },
          consent: { termsVersion: 't1', privacyVersion: 'p1' },
          ...(token === null ? {} : { turnstileToken: token }),
        },
      });
    };
    const refusedEmail = `turnstile-${randomUUID()}@notes.invalid`;
    for (const token of [null, 'bad-token']) {
      const refused = await signUpWith(refusedEmail, token);
      assert.equal(refused.statusCode, 403, String(token));
      assert.equal(
        refused.json<{ code: unknown }>().code,
        'human_check_failed',
      );
    }
    const acceptedEmail = `turnstile-${randomUUID()}@notes.invalid`;
    const accepted = await signUpWith(acceptedEmail, 'good-token');
    assert.equal(accepted.statusCode, 202);
    // A sign-up without a token asks the service nothing. A token goes with
    // the client address.
    assert.deepEqual(
      asked.map((entry) => entry.response),
      ['bad-token', 'good-token'],
    );
    assert.ok(asked.every((entry) => entry.remoteip !== ''));
    const deadline = Date.now() + 5000;
    while (
      !mailed.some((message) => message.to === acceptedEmail) &&
      Date.now() < deadline
    )
      await delay(10);
    assert.ok(mailed.some((message) => message.to === acceptedEmail));
    assert.ok(!mailed.some((message) => message.to === refusedEmail));
  } finally {
    await served.close();
  }
});

await test('the setup state names no Turnstile site key while the check is off', async () => {
  assert.equal((await getSetupStatus()).data?.turnstileSiteKey, null);
});

await test('a sign-up over the daily message budget is paused and makes no account', async () => {
  const mailed: MailMessage[] = [];
  // Plan limits make this a hosted configuration, which has the budget.
  const served = await createApp(
    loadServerConfig({
      ...environment(database.runtimeUrl, database.authUrl, storageRoot),
      TIDYNOTEBOOK_NEW_ACCOUNT_PLAN_LIMITS: '{"ownedWorkspaces":1}',
    }),
    {
      mail: {
        send: (message) => {
          mailed.push(message);
          return Promise.resolve();
        },
      },
    },
  );
  const session = await openSession(database.migrationUrl);
  const budgetKey = 'hosted-signup-mail';
  const used = async (): Promise<number> =>
    Number(
      (
        await session.query<{ count: number }>(
          'select count from attempt_counters where key = $1',
          [budgetKey],
        )
      )[0]?.count ?? 0,
    );
  const setUsed = (count: number) =>
    session.query(
      `insert into attempt_counters (key, count, window_started_at)
         values ($1, $2, clock_timestamp())
       on conflict (key) do update
         set count = $2, window_started_at = clock_timestamp()`,
      [budgetKey, count],
    );
  const headers = { host: '127.0.0.1', origin: 'http://127.0.0.1' };
  const signUpWith = async (
    email: string,
    proofOf: (value: string, difficulty: number) => string = solve,
  ) => {
    const issued = await served.inject({
      method: 'GET',
      url: '/api/registrations/challenge',
      headers,
    });
    const challenge = issued.json<{
      challenge: string;
      value: string;
      difficulty: number;
    }>();
    return served.inject({
      method: 'POST',
      url: '/api/registrations/open',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: {
        email,
        password: 'paused-password-123456',
        proof: {
          challenge: challenge.challenge,
          solution: proofOf(challenge.value, challenge.difficulty),
        },
        consent: { termsVersion: 't1', privacyVersion: 'p1' },
      },
    });
  };
  const pendingUsers = async (email: string): Promise<number> =>
    (await session.query('select 1 from auth_user where email = $1', [email]))
      .length;
  const mailedTo = async (email: string): Promise<number> => {
    await delay(200);
    return mailed.filter((message) => message.to === email).length;
  };
  try {
    // A refused proof takes no message of the budget.
    await session.query('delete from attempt_counters where key = $1', [
      budgetKey,
    ]);
    const forged = await signUpWith(
      `forged-${randomUUID()}@notes.invalid`,
      (value, difficulty) => {
        for (let counter = 0; ; counter += 1) {
          const solution = counter.toString(36);
          const digest = createHash('sha256')
            .update(proofInput(value, solution))
            .digest();
          if (leadingZeroBits(digest) < difficulty) return solution;
        }
      },
    );
    assert.equal(forged.statusCode, 403);
    assert.equal(await used(), 0);

    const counted = `counted-${randomUUID()}@notes.invalid`;
    assert.equal((await signUpWith(counted)).statusCode, 202);
    assert.equal(await used(), 1);
    assert.equal(await mailedTo(counted), 1);

    // The last message of the day still goes.
    await setUsed(59);
    const last = `last-${randomUUID()}@notes.invalid`;
    assert.equal((await signUpWith(last)).statusCode, 202);
    assert.equal(await mailedTo(last), 1);

    // The budget is used: a new and a known address get the same refusal,
    // no pending user and no message.
    const paused = `paused-${randomUUID()}@notes.invalid`;
    for (const email of [paused, ownerEmail]) {
      const refused = await signUpWith(email);
      assert.equal(refused.statusCode, 429, email);
      const problem = refused.json<{ code: unknown; detail: unknown }>();
      assert.equal(problem.code, 'sign_ups_paused');
      assert.equal(
        problem.detail,
        'Sign-ups are paused for today. Try again tomorrow.',
      );
    }
    assert.equal(await pendingUsers(paused), 0);
    assert.equal(await mailedTo(paused), 0);

    // The next day of the budget takes the sign-up again.
    await session.query('delete from attempt_counters where key = $1', [
      budgetKey,
    ]);
    assert.equal((await signUpWith(paused)).statusCode, 202);
    assert.equal(await pendingUsers(paused), 1);
    assert.equal(await mailedTo(paused), 1);
  } finally {
    await session.query('delete from attempt_counters where key = $1', [
      budgetKey,
    ]);
    await session.close();
    await served.close();
  }
});

await app.close();
await database.destroy();
await rm(storageRoot, { recursive: true, force: true });
