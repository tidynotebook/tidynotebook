import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  configureClient,
  createOwner,
  createInvitation,
  registerAccount,
  getAccount,
  getSetupStatus,
  createApiKey,
  createPublishedLink,
  getPublishedPage,
  listFiles,
  listWorkspaces,
  inspectWorkspaceExport,
  exportWorkspace,
  readOperatorAccount,
  setOperatorAccountControls,
} from '@tidynotebook/api-client';
import { createApp, loadServerConfig } from '@tidynotebook/server';
import { createDisposableDatabase, openSession } from './support/database.ts';
import {
  createTrialRecheck,
  trialOffer,
  trialStatus,
} from '../../apps/web/src/lib/trial.ts';

const database = await createDisposableDatabase();
const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-trial-test-'));
const operatorToken = `operator-${randomUUID()}-${randomUUID()}`;
const app = await createApp(
  loadServerConfig({
    TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
    TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
    TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
    TIDYNOTEBOOK_STORAGE_ROOT: directory,
    TIDYNOTEBOOK_AUTH_SECRET: 'trial-account-test-secret-0123456789',
    TIDYNOTEBOOK_LOG_LEVEL: 'silent',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '8388608',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
    TIDYNOTEBOOK_BREACH_CHECK: 'off',
    TIDYNOTEBOOK_RATE_LIMIT_MAX: '10000',
    TIDYNOTEBOOK_ACCOUNT_LIMIT_BYTES: '10000000000',
    TIDYNOTEBOOK_NEW_ACCOUNT_TEXT_LIMIT_BYTES: '2000000000',
    TIDYNOTEBOOK_NEW_ACCOUNT_PUBLISHED_TRANSFER_LIMIT_BYTES: '10000000000',
    TIDYNOTEBOOK_NEW_ACCOUNT_DOWNLOAD_LIMIT_BYTES: '20000000000',
    TIDYNOTEBOOK_NEW_ACCOUNT_TEAMS: 'false',
    TIDYNOTEBOOK_NEW_ACCOUNT_COLLABORATION: 'false',
    TIDYNOTEBOOK_NEW_ACCOUNT_TRIAL_SECONDS: '1209600',
    TIDYNOTEBOOK_NEW_ACCOUNT_REMOVE_AFTER: '30d',
    TIDYNOTEBOOK_OPERATOR_TOKEN: operatorToken,
    TIDYNOTEBOOK_ACCOUNT_PORTAL_URL: 'https://billing.example.test',
  }),
);
await app.listen({ host: '127.0.0.1', port: 0 });
const address = app.server.address();
if (address === null || typeof address === 'string')
  throw new Error('No test port.');
configureClient(`http://127.0.0.1:${String(address.port)}`, undefined);
const origin = { origin: 'http://127.0.0.1' };
const operator = { authorization: `Bearer ${operatorToken}` };
function cookies(response: Response | undefined): string {
  assert.ok(response);
  return response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
}
try {
  await test('trial authorization covers an existing session and API key before the sweep; locked export remains available', async () => {
    const trialSeconds = (await getSetupStatus()).data?.newAccountTrialSeconds;
    assert.equal(trialSeconds, 1209600);
    const offer = trialOffer(trialSeconds ?? null) ?? '';
    assert.match(offer, /for 14 days from account creation/);
    assert.match(offer, /No card is required/);
    assert.match(offer, /no automatic charge/);
    const first = await createOwner({
      headers: origin,
      body: {
        email: 'trial-admin@notes.invalid',
        password: 'trial-admin-safe-password',
      },
    });
    assert.equal(first.response?.status, 201);
    const admin = { ...origin, cookie: cookies(first.response) };
    const adminAccount = await getAccount({ headers: admin });
    assert.equal(adminAccount.data?.controls.trialState, 'none');
    assert.equal(adminAccount.data?.controls.trialEndsAt, null);
    assert.ok(adminAccount.data);
    assert.equal(trialStatus(adminAccount.data.controls, Date.now()), null);
    assert.equal(adminAccount.data?.controls.textLimitBytes, null);
    assert.equal(adminAccount.data?.controls.publishedTransferLimitBytes, null);
    assert.equal(adminAccount.data?.controls.downloadLimitBytes, null);
    assert.deepEqual(adminAccount.data?.controls.features, {
      teams: true,
      collaboration: true,
    });
    const invite = await createInvitation({
      headers: admin,
      body: { email: 'trial-member@notes.invalid' },
    });
    assert.ok(invite.data?.link);
    const registered = await registerAccount({
      headers: origin,
      body: {
        invitation: new URL(invite.data.link).hash.slice(1),
        password: 'trial-member-safe-password',
      },
    });
    assert.equal(registered.response?.status, 201);
    const headers = { ...origin, cookie: cookies(registered.response) };
    const account = (await getAccount({ headers })).data;
    assert.ok(account);
    assert.equal(account.controls.trialState, 'active');
    assert.equal(
      trialStatus(account.controls, Date.now()),
      'Trial: 14 days left',
    );
    // The notice counts down to the fixed deadline and changes exactly at it.
    assert.ok(account.controls.trialEndsAt);
    const end = Date.parse(account.controls.trialEndsAt);
    for (const [before, notice] of [
      [2 * 3600000, 'Trial: 2 hours left'],
      [3600000, 'Trial: 1 hour left'],
      [3600000 - 1, 'Trial: 60 minutes left'],
      [2 * 60000, 'Trial: 2 minutes left'],
      [60000, 'Trial: 1 minute left'],
      [1, 'Trial: less than 1 minute left'],
      [0, 'Checking your trial access. Your account will update shortly.'],
    ] as const)
      assert.equal(trialStatus(account.controls, end - before), notice);
    assert.equal(account.controls.standing, 'active');
    assert.equal(account.controls.removalAt, null);
    assert.equal(account.controls.limitBytes, 10000000000);
    assert.equal(account.controls.textLimitBytes, 2000000000);
    assert.equal(account.controls.publishedTransferLimitBytes, 10000000000);
    assert.equal(account.controls.downloadLimitBytes, 20000000000);
    assert.deepEqual(account.controls.features, {
      teams: false,
      collaboration: false,
    });
    const listed = await listWorkspaces({ headers });
    const workspaceId = listed.data?.workspaces[0]?.workspaceId;
    assert.ok(workspaceId);
    const notes = await listFiles({ headers, path: { workspaceId } });
    const fileId = notes.data?.files[0]?.fileId;
    assert.ok(fileId);
    const published = await createPublishedLink({
      headers,
      path: { workspaceId },
      body: { scope: { kind: 'note', fileId } },
    });
    assert.ok(published.data);
    const token = published.data.token;
    const publicRead = async (): Promise<string> =>
      String((await getPublishedPage({ path: { token } })).data ?? '');
    assert.ok(!(await publicRead()).includes('This link is not available.'));
    const key = (await createApiKey({ headers, body: { name: 'Trial key' } }))
      .data;
    assert.ok(key);
    const keyHeaders = { authorization: `Bearer ${key.token}` };
    assert.equal(
      (await listFiles({ headers: keyHeaders, path: { workspaceId } })).response
        ?.status,
      200,
    );
    const setup = await openSession(database.migrationUrl);
    try {
      await setup.query(
        'update accounts set trial_ends_at=statement_timestamp() where id=$1',
        [account.accountId],
      );
    } finally {
      await setup.close();
    }
    for (const auth of [headers, keyHeaders]) {
      assert.equal(
        (await listFiles({ headers: auth, path: { workspaceId } })).response
          ?.status,
        423,
      );
    }
    assert.ok((await publicRead()).includes('This link is not available.'));
    const expired = (await getAccount({ headers })).data;
    assert.equal(expired?.controls.trialState, 'expired');
    assert.ok(expired);
    assert.equal(
      trialStatus(expired.controls, Date.now()),
      'Your trial ended. No charge was made.',
    );
    assert.equal(expired?.controls.standing, 'locked');
    assert.ok(expired?.controls.removalAt);
    assert.equal(
      (await inspectWorkspaceExport({ headers, path: { workspaceId } }))
        .response?.status,
      200,
    );
    assert.equal(
      (await exportWorkspace({ headers, path: { workspaceId } })).response
        ?.status,
      200,
    );
    const current = (
      await readOperatorAccount({
        headers: operator,
        path: { accountId: account.accountId },
      })
    ).data;
    assert.ok(current);
    assert.equal(current.controls.trialState, 'expired');
    const paid = await setOperatorAccountControls({
      headers: operator,
      path: { accountId: account.accountId },
      body: { revision: current.controls.revision, standing: 'active' },
    });
    assert.equal(paid.response?.status, 200);
    assert.equal(paid.data?.controls.trialState, 'ended');
    assert.ok(paid.data);
    assert.equal(trialStatus(paid.data.controls, Date.now()), null);
    assert.ok(!(await publicRead()).includes('This link is not available.'));
    assert.equal(
      (await listFiles({ headers: keyHeaders, path: { workspaceId } })).response
        ?.status,
      200,
    );
  });

  await test('the trial offer names the configured duration in its largest exact unit', () => {
    assert.equal(trialOffer(null), null);
    for (const [seconds, duration] of [
      [86400, '1 day'],
      [3600, '1 hour'],
      [60, '1 minute'],
      [1, '1 second'],
      [3601, '3601 seconds'],
      [120, '2 minutes'],
    ] as const)
      assert.match(
        trialOffer(seconds) ?? '',
        new RegExp(`for ${duration} from account creation`),
      );
  });

  await test('an account read after the trial deadline is retried at most every 30 seconds', (t) => {
    let reads = 0;
    const check = createTrialRecheck(() => {
      reads += 1;
      // A synchronous adoption of the account checks again at once.
      assert.equal(check(1000), 30000);
    });
    assert.equal(check(1000), 30000);
    // Repeated account adoption and focus use the same request gate.
    for (let i = 0; i < 100; i += 1) assert.equal(check(1000), 30000);
    assert.equal(check(1001), 29999);
    assert.equal(check(30999), 1);
    assert.equal(reads, 1);
    // The gate uses monotonic time, so a change of the wall clock moves nothing.
    t.mock.method(Date, 'now', () => -100000);
    assert.equal(check(2000), 29000);
    assert.equal(reads, 1);
    assert.equal(check(31000), 30000);
    assert.equal(reads, 2);
  });
} finally {
  await app.close();
  await database.destroy();
  await rm(directory, { recursive: true, force: true });
}
