/**
 * The legal documents that an account accepts, through the served
 * composition (records 0114 and 0120).
 *
 * The installation names its terms and its privacy notice, a mail transport
 * of this test and a published origin, so it has every part that open
 * registration needs. Each check reads what a person gets and what the
 * account stored.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  acceptLegalDocuments,
  configureClient,
  createApiKey,
  createInvitation,
  createOwner,
  getAccount,
  getSetupStatus,
  getSignUpChallenge,
  registerAccount,
  signInWithPassword,
  signUpAccount,
  updateInstallation,
  updateProfile,
  verifyAddress,
} from '@tidynotebook/api-client';
import { leadingZeroBits, proofInput } from '@tidynotebook/core';
import {
  createApp,
  loadServerConfig,
  type MailMessage,
} from '@tidynotebook/server';
import { createDisposableDatabase, openSession } from './support/database.ts';

function responseOf(response: Response | undefined): Response {
  if (response === undefined)
    throw new Error('The generated client returned no HTTP response.');
  return response;
}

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

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'tidynotebook-legal-test-'));

/** The environment of a server that names one version of the terms. */
function environment(termsVersion: string): Record<string, string | undefined> {
  return {
    TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
    TIDYNOTEBOOK_PUBLISHED_ORIGIN: 'http://pages.test',
    TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
    TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
    TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
    TIDYNOTEBOOK_AUTH_SECRET: 'legal-documents-test-secret-0123456789',
    TIDYNOTEBOOK_LOG_LEVEL: 'silent',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '1048576',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
    TIDYNOTEBOOK_RATE_LIMIT_MAX: '10000',
    TIDYNOTEBOOK_BREACH_CHECK: 'off',
    TIDYNOTEBOOK_SIGNUP_DIFFICULTY: '8',
    TIDYNOTEBOOK_TERMS_URL: 'https://example.test/terms',
    TIDYNOTEBOOK_TERMS_VERSION: termsVersion,
    TIDYNOTEBOOK_PRIVACY_URL: 'https://example.test/privacy',
    TIDYNOTEBOOK_PRIVACY_VERSION: 'p1',
  };
}

const sent: MailMessage[] = [];
const mail = {
  send: (message: MailMessage): Promise<void> => {
    sent.push(message);
    return Promise.resolve();
  },
};

/** Starts one server and points the generated client at it. */
async function serve(termsVersion: string) {
  const app = await createApp(loadServerConfig(environment(termsVersion)), {
    mail,
  });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address: string | AddressInfo | null = app.server.address();
  if (address === null || typeof address === 'string')
    throw new Error('The test server did not bind a TCP port.');
  configureClient(`http://127.0.0.1:${String(address.port)}`, undefined);
  return app;
}

let app = await serve('t1');
const origin = { origin: 'http://127.0.0.1' };
const created = await createOwner({
  headers: origin,
  body: { email: 'owner@notes.invalid', password: 'owner-password-123456' },
});
assert.equal(responseOf(created.response).status, 201);
const owner = {
  ...origin,
  cookie: cookieHeader(responseOf(created.response).headers.getSetCookie()),
};

/** The consent that one account stored, read as the database owner. */
async function storedConsent(accountId: string): Promise<unknown[]> {
  const session = await openSession(database.migrationUrl);
  try {
    return await session.query(
      'select terms_version, privacy_version from account_consents where account_id = $1',
      [accountId],
    );
  } finally {
    await session.close();
  }
}

/** A proof of work for one sign-up. */
async function proof(): Promise<{ challenge: string; solution: string }> {
  const issued = await getSignUpChallenge({ headers: origin });
  assert.ok(issued.data !== undefined, JSON.stringify(issued.error));
  for (let counter = 0; ; counter += 1) {
    const solution = counter.toString(36);
    const digest = createHash('sha256')
      .update(proofInput(issued.data.value, solution))
      .digest();
    if (leadingZeroBits(digest) >= issued.data.difficulty)
      return { challenge: issued.data.challenge, solution };
  }
}

await test('the installation names both documents to a stranger', async () => {
  const status = await getSetupStatus();
  assert.deepEqual(status.data?.legalDocuments, {
    terms: { url: 'https://example.test/terms', version: 't1' },
    privacy: { url: 'https://example.test/privacy', version: 'p1' },
  });
});

await test('an account accepts the current versions, and the version is stored', async () => {
  const account = await getAccount({ headers: owner });
  assert.equal(account.data?.consentRequired, true);
  const stale = await acceptLegalDocuments({
    headers: owner,
    body: { termsVersion: 't0', privacyVersion: 'p1' },
  });
  assert.equal(responseOf(stale.response).status, 409);
  assert.equal(memberOf(stale.error, 'code'), 'consent_required');
  const accepted = await acceptLegalDocuments({
    headers: owner,
    body: { termsVersion: 't1', privacyVersion: 'p1' },
  });
  assert.equal(responseOf(accepted.response).status, 200);
  assert.equal(
    (await getAccount({ headers: owner })).data?.consentRequired,
    false,
  );
  assert.deepEqual(await storedConsent(account.data?.accountId ?? ''), [
    { terms_version: 't1', privacy_version: 'p1' },
  ]);
});

await test('an installation with every part opens registration', async () => {
  const opened = await updateInstallation({
    headers: owner,
    body: { registrationPolicy: 'open' },
  });
  assert.equal(opened.error, undefined, JSON.stringify(opened.error));
  assert.equal(opened.data?.registrationPolicy, 'open');
});

/** Signs up with consent, and answers the cookies of the sign-up browser and the link. */
async function signUpWithConsent(email: string, password: string) {
  const taken = await signUpAccount({
    headers: origin,
    body: {
      email,
      password,
      proof: await proof(),
      consent: { termsVersion: 't1', privacyVersion: 'p1' },
    },
  });
  assert.equal(responseOf(taken.response).status, 202);
  // The message leaves after the answer.
  const deadline = Date.now() + 5000;
  let link: string | undefined;
  while (link === undefined && Date.now() < deadline) {
    link = sent
      .filter((message) => message.to === email)
      .flatMap((message) => message.text.split('\n'))
      .find((line) => line.includes('/verify#'));
    if (link === undefined) await delay(10);
  }
  return {
    browser: cookieHeader(responseOf(taken.response).headers.getSetCookie()),
    token: new URL(link ?? 'http://x/').hash.slice(1),
  };
}

/** The account of one address after a sign-in with its password. */
async function accountAfterSignIn(email: string, password: string) {
  const signed = await signInWithPassword({
    headers: origin,
    body: { email, password },
  });
  const headers = {
    ...origin,
    cookie: cookieHeader(responseOf(signed.response).headers.getSetCookie()),
  };
  return (await getAccount({ headers })).data;
}

await test('a sign-up needs consent, and the new account keeps it', async () => {
  const email = `consent-${randomUUID()}@notes.invalid`;
  const password = 'consent-password-12345';
  const refused = await signUpAccount({
    headers: origin,
    body: { email, password, proof: await proof() },
  });
  assert.equal(responseOf(refused.response).status, 409);
  assert.equal(memberOf(refused.error, 'code'), 'consent_required');
  assert.equal(sent.filter((message) => message.to === email).length, 0);
  const { browser, token } = await signUpWithConsent(email, password);
  const verified = await verifyAddress({
    headers: { ...origin, cookie: browser },
    body: { token },
  });
  assert.equal(responseOf(verified.response).status, 200);
  const account = await accountAfterSignIn(email, password);
  assert.equal(account?.consentRequired, false);
  assert.deepEqual(await storedConsent(account?.accountId ?? ''), [
    { terms_version: 't1', privacy_version: 'p1' },
  ]);
});

await test('a link opened in another browser asks for consent at the first sign-in', async () => {
  const email = `consent-other-${randomUUID()}@notes.invalid`;
  const password = 'consent-other-password-12345';
  const { token } = await signUpWithConsent(
    email,
    'consent-sign-up-password-1',
  );
  const verified = await verifyAddress({
    headers: origin,
    body: { token, password },
  });
  assert.equal(responseOf(verified.response).status, 200);
  const account = await accountAfterSignIn(email, password);
  assert.equal(account?.consentRequired, true);
  assert.deepEqual(await storedConsent(account?.accountId ?? ''), []);
});

await test('more first accepts at once than the pool has connections all succeed', async () => {
  const email = `consent-burst-${randomUUID()}@notes.invalid`;
  const password = 'consent-burst-password-12345';
  const { token } = await signUpWithConsent(email, 'consent-burst-sign-up-1');
  const verified = await verifyAddress({
    headers: origin,
    body: { token, password },
  });
  assert.equal(responseOf(verified.response).status, 200);
  const signed = await signInWithPassword({
    headers: origin,
    body: { email, password },
  });
  const headers = {
    ...origin,
    cookie: cookieHeader(responseOf(signed.response).headers.getSetCookie()),
  };
  // The identity pool has 10 connections. Each accept uses one of them.
  const answers = await Promise.all(
    Array.from({ length: 15 }, () =>
      acceptLegalDocuments({
        headers,
        body: { termsVersion: 't1', privacyVersion: 'p1' },
      }),
    ),
  );
  assert.deepEqual(
    answers.map((answer) => responseOf(answer.response).status),
    Array.from({ length: 15 }, () => 200),
  );
  const account = await getAccount({ headers });
  assert.equal(account.data?.consentRequired, false);
  assert.deepEqual(await storedConsent(account.data?.accountId ?? ''), [
    { terms_version: 't1', privacy_version: 'p1' },
  ]);
});

await test('an invited person accepts the documents, and the account keeps it', async () => {
  const email = `invited-${randomUUID()}@notes.invalid`;
  const invited = await createInvitation({ headers: owner, body: { email } });
  assert.equal(invited.error, undefined, JSON.stringify(invited.error));
  const link = sent
    .filter((message) => message.to === email)
    .flatMap((message) => message.text.split('\n'))
    .find((line) => line.startsWith('http://127.0.0.1/invitation#'));
  const invitation = new URL(link ?? 'http://x/').hash.slice(1);
  const password = 'invited-password-12345';
  // An acceptance with no consent makes nothing, and the invitation stays
  // open for the next attempt.
  const refused = await registerAccount({
    headers: origin,
    body: { invitation, password },
  });
  assert.equal(responseOf(refused.response).status, 409);
  assert.equal(memberOf(refused.error, 'code'), 'consent_required');
  const stale = await registerAccount({
    headers: origin,
    body: {
      invitation,
      password,
      consent: { termsVersion: 't0', privacyVersion: 'p1' },
    },
  });
  assert.equal(memberOf(stale.error, 'code'), 'consent_required');
  const registered = await registerAccount({
    headers: origin,
    body: {
      invitation,
      password,
      consent: { termsVersion: 't1', privacyVersion: 'p1' },
    },
  });
  assert.equal(responseOf(registered.response).status, 201);
  const headers = {
    ...origin,
    cookie: cookieHeader(
      responseOf(registered.response).headers.getSetCookie(),
    ),
  };
  const account = await getAccount({ headers });
  // The new account opens at once, with no second consent step.
  assert.equal(account.data?.consentRequired, false);
  assert.deepEqual(await storedConsent(account.data?.accountId ?? ''), [
    { terms_version: 't1', privacy_version: 'p1' },
  ]);
});

await test('the server serves a document from its file, and only that one', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-legal-files-'));
  const terms = join(directory, 'terms.md');
  await writeFile(
    terms,
    '# Terms of service\n\nRun by **Example Ltd**.\n\n<script>alert(1)</script>\n',
  );
  const config = loadServerConfig({
    ...environment('t1'),
    TIDYNOTEBOOK_TERMS_URL: undefined,
    TIDYNOTEBOOK_TERMS_FILE: terms,
  });
  const served = await createApp(config, { mail });
  try {
    assert.deepEqual(config.legalDocuments?.terms, {
      url: 'http://127.0.0.1/legal/terms',
      version: 't1',
    });
    const page = await served.inject({
      method: 'GET',
      url: '/legal/terms',
      headers: { host: '127.0.0.1' },
    });
    assert.equal(page.statusCode, 200);
    assert.match(String(page.headers['content-type']), /^text\/html/);
    assert.match(
      String(page.headers['content-security-policy']),
      /script-src 'none'/,
    );
    assert.equal(page.headers['cache-control'], 'private, no-cache');
    assert.match(page.body, /<title>Terms<\/title>/);
    assert.match(page.body, /<h1[^>]*>Terms of service<\/h1>/);
    assert.match(page.body, /<strong>Example Ltd<\/strong>/);
    // The one sanitized renderer drops raw HTML, so no script reaches it.
    assert.equal(page.body.includes('<script'), false);
    assert.match(page.body, /href="\/legal\/privacy">Privacy notice<\/a>/);
    assert.equal((page.body.match(/<footer/g) ?? []).length, 1);
    assert.ok(page.body.includes('href="https://example.test/privacy"'));
    assert.ok(page.body.includes('href="http://127.0.0.1/legal/terms"'));
    assert.doesNotMatch(
      page.body,
      /href="https:\/\/(?:app\.|billing\.)?tidynotebook\.com|mailto:support@/,
    );
    // The privacy notice lives at an external address, so this server holds
    // no page for it.
    const other = await served.inject({
      method: 'GET',
      url: '/legal/privacy',
      headers: { host: '127.0.0.1' },
    });
    assert.equal(other.statusCode, 404);
    const unknown = await served.inject({
      method: 'GET',
      url: '/legal/cookies',
      headers: { host: '127.0.0.1' },
    });
    assert.equal(unknown.statusCode, 400);
    // The published origin serves published pages and nothing else.
    const published = await served.inject({
      method: 'GET',
      url: '/legal/terms',
      headers: { host: 'pages.test' },
    });
    assert.notEqual(published.statusCode, 200);
  } finally {
    await served.close();
    await rm(directory, { recursive: true, force: true });
  }
});

await test('a raised version asks for consent again before the application opens', async () => {
  const key = await createApiKey({
    headers: owner,
    body: { name: 'Before the new terms' },
  });
  assert.ok(key.data, JSON.stringify(key.error));
  const bearer = { authorization: `Bearer ${key.data.token}` };
  await app.close();
  app = await serve('t2');
  const account = await getAccount({ headers: owner });
  assert.equal(account.data?.consentRequired, true);
  // The session keeps only the list of record 0120 until it accepts.
  for (const refused of [
    await createApiKey({ headers: owner, body: { name: 'After' } }),
    await updateProfile({ headers: owner, body: { name: 'Owner' } }),
  ]) {
    assert.equal(responseOf(refused.response).status, 403);
    assert.equal(memberOf(refused.error, 'code'), 'consent_required');
  }
  // A key made under the earlier version keeps its access.
  const used = await updateProfile({
    headers: bearer,
    body: { name: 'Program' },
  });
  assert.equal(responseOf(used.response).status, 200);
  const accepted = await acceptLegalDocuments({
    headers: owner,
    body: { termsVersion: 't2', privacyVersion: 'p1' },
  });
  assert.equal(responseOf(accepted.response).status, 200);
  assert.equal(
    (await getAccount({ headers: owner })).data?.consentRequired,
    false,
  );
  const made = await createApiKey({ headers: owner, body: { name: 'After' } });
  assert.equal(responseOf(made.response).status, 201);
});

await app.close();
await database.destroy();
await rm(storageRoot, { recursive: true, force: true });
