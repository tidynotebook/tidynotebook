import assert from 'node:assert/strict';
import test from 'node:test';
import type { AccountSummary, Invitation } from '@tidynotebook/api-client';
import {
  accountActionLabel,
  accountActions,
  accountFacts,
  accountName,
  bytesOfGigabytes,
  enabledAdministrators,
  gigabytesOf,
  invitationFacts,
  lifetimeWords,
  invitationTokenOf,
  registrationPolicyLocked,
  registrationPolicyText,
  missingPartsOf,
  openRegistrationMissingText,
  profileNameProblem,
  refusedInvitation,
  resetTokenOf,
  unlessAccount,
  verificationTokenOf,
  verificationRecoveryOf,
  verificationTitleOf,
} from './accounts.ts';
import { formatBytes, storageLine } from './byte-words.ts';

const now = Date.parse('2026-09-26T12:00:00.000Z');

await test('a profile name needs visible text within the account limit', () => {
  assert.equal(profileNameProblem(' Ada '), null);
  assert.equal(profileNameProblem('   '), 'Enter a name.');
  assert.equal(
    profileNameProblem('a'.repeat(257)),
    'Use a name with no more than 256 characters.',
  );
});

function account(extra: Partial<AccountSummary> = {}): AccountSummary {
  return {
    accountId: '11111111-1111-4111-8111-111111111111',
    email: 'ada@example.test',
    name: 'ada@example.test',
    installationRole: 'member',
    state: 'enabled',
    createdAt: '2026-09-01T12:00:00.000Z',
    lastActiveAt: '2026-09-26T10:00:00.000Z',
    storage: { usedBytes: 1500, limitBytes: 5 * 1000 ** 3 },
    controls: {
      revision: 1,
      standing: 'active',
      removalAt: null,
      trialEndsAt: null,
      trialState: 'none',
      limitBytes: 5 * 1000 ** 3,
      textLimitBytes: null,
      publishedTransferLimitBytes: null,
      downloadLimitBytes: null,
      memberLimit: null,
      features: { teams: true, collaboration: true },
    },
    self: false,
    ...extra,
  };
}

await test('a byte count reads in one unit with at most one decimal', () => {
  assert.equal(formatBytes(0), '0 bytes');
  // A count of one takes the whole phrase of one, as a limit of one byte
  // reads on the account page.
  assert.equal(formatBytes(1), '1 byte');
  assert.equal(formatBytes(512), '512 bytes');
  assert.equal(formatBytes(1500), '1.5 KB');
  assert.equal(formatBytes(12_000_000), '12 MB');
  assert.equal(formatBytes(15 * 1000 * 1000), '15 MB');
  assert.equal(formatBytes(10_000_000_000), '10 GB');
  assert.equal(formatBytes(-1), '');
});

await test('the storage line is empty when the limit is unknown', () => {
  assert.equal(
    storageLine({ usedBytes: 1500, limitBytes: 5 * 1000 ** 3 }),
    '1.5 KB of 5 GB used',
  );
  // Existing stored limits keep their bytes and use the same decimal display.
  assert.equal(
    storageLine({ usedBytes: 12 * 1024 * 1024, limitBytes: 5 * 1000 ** 3 }),
    '13 MB of 5 GB used',
  );
  assert.equal(storageLine({ usedBytes: 0, limitBytes: 0 }), '');
});

await test('a limit in gigabytes goes both ways and refuses a non-number', () => {
  assert.equal(bytesOfGigabytes('5'), 5 * 1000 ** 3);
  assert.equal(bytesOfGigabytes(' 0,5 '), 0.5 * 1000 ** 3);
  assert.equal(gigabytesOf(5 * 1000 ** 3), '5');
  for (const bytes of [1, 5_368_709_120, 10_000_000_000])
    assert.equal(bytesOfGigabytes(gigabytesOf(bytes)), bytes);
  for (const bad of ['', '0', '-1', 'ten', '1e3', '99999999999'])
    assert.equal(bytesOfGigabytes(bad), null, bad);
});

await test('the token of an invitation comes from the fragment only', () => {
  const token = 'A'.repeat(43);
  assert.equal(invitationTokenOf(`#${token}`), token);
  assert.equal(invitationTokenOf(token), token);
  assert.equal(invitationTokenOf('#short'), null);
  assert.equal(invitationTokenOf(''), null);
  assert.equal(invitationTokenOf(`#${token}x`), null);
});

await test('a signed-in person who used the invitation reads where the workspace is', () => {
  const signedIn = refusedInvitation(true);
  assert.match(signedIn.message, /The workspace is in your list/);
  assert.equal(signedIn.action, 'Open Tidy Notebook');
  const signedOut = refusedInvitation(false);
  assert.doesNotMatch(signedOut.message, /workspace/);
  assert.equal(signedOut.action, 'Go to my notes');
});

await test('a name that repeats the address is no name', () => {
  assert.equal(accountName(account()), 'ada@example.test');
  assert.equal(accountName(account({ name: 'Ada' })), 'Ada');
  assert.equal(accountName(account({ name: null, email: null })), 'Account');
});

await test('a deleted account closes its own page only', () => {
  const [gone, other] = [{ accountId: 'gone' }, { accountId: 'other' }].map(
    account,
  );
  assert.ok(gone && other);
  assert.equal(unlessAccount(gone)({ ...gone }), null);
  assert.equal(unlessAccount(gone)(other), other);
  assert.equal(unlessAccount(gone)(null), null);
});

await test('the facts of a row name the role, the state and the activity', () => {
  assert.deepEqual(accountFacts(account(), now), [
    'Member',
    'Active 2 hours ago',
    '1.5 KB of 5 GB used',
  ]);
  assert.deepEqual(
    accountFacts(
      account({
        self: true,
        installationRole: 'administrator',
        state: 'disabled',
        lastActiveAt: null,
        name: 'Ada',
      }),
      now,
    ),
    [
      'You',
      'Administrator',
      'Disabled',
      'Not signed in',
      '1.5 KB of 5 GB used',
      'ada@example.test',
    ],
  );
  // A locked account says so beside its role.
  const base = account();
  assert.deepEqual(
    accountFacts(
      account({
        controls: {
          ...base.controls,
          standing: 'locked',
          removalAt: '2026-10-26T12:00:00.000Z',
        },
      }),
      now,
    ).slice(0, 2),
    ['Member', 'Locked'],
  );
});

await test('the last enabled administrator offers no change that would lose it', () => {
  const last = account({ installationRole: 'administrator', self: true });
  assert.equal(enabledAdministrators([last, account()]), 1);
  assert.deepEqual(accountActions(last, 1), ['change-controls']);
  // With a second administrator the same row offers the changes, and the
  // own account still offers no removal here.
  assert.deepEqual(accountActions(last, 2), [
    'make-member',
    'disable',
    'change-controls',
  ]);
  assert.deepEqual(accountActions(account(), 1), [
    'make-administrator',
    'disable',
    'change-controls',
    'remove',
  ]);
  assert.deepEqual(accountActions(account({ state: 'disabled' }), 1), [
    'make-administrator',
    'enable',
    'change-controls',
    'remove',
  ]);
  for (const action of accountActions(account(), 1))
    assert.match(accountActionLabel(action), /^[A-Z][a-z ]+$/);
  // One term for one thing: an account that goes for good is deleted.
  assert.equal(accountActionLabel('remove'), 'Delete account');
});

await test('an invitation row says when it expires and how it travelled', () => {
  const invitation: Invitation = {
    invitationId: '22222222-2222-4222-8222-222222222222',
    email: 'bea@example.test',
    createdAt: '2026-09-26T11:00:00.000Z',
    expiresAt: '2026-09-29T12:00:00.000Z',
    state: 'pending',
    mailed: false,
  };
  assert.deepEqual(invitationFacts(invitation, now), [
    'Expires in 3 days',
    'Link shown once',
  ]);
  assert.deepEqual(
    invitationFacts({ ...invitation, state: 'expired', mailed: true }, now),
    ['Expired', 'Sent by email'],
  );
});

await test('the registration policy reads as one sentence', () => {
  assert.equal(
    registrationPolicyText('invitation', 'application'),
    'Only a person with an invitation can make an account.',
  );
  assert.match(
    registrationPolicyText('open', 'application'),
    /proves their address/,
  );
  assert.equal(registrationPolicyLocked('application'), false);
});

await test('a policy that the environment names says where it changes', () => {
  assert.equal(
    registrationPolicyText('open', 'environment'),
    'A person who proves their address can make an account. The server environment sets this, so it changes there and not on this page.',
  );
  assert.equal(registrationPolicyLocked('environment'), true);
});

await test('a verification link reads its token from the fragment only', () => {
  assert.equal(
    verificationTokenOf('#v1.dXNlcg.1790000000.abc_-'),
    'v1.dXNlcg.1790000000.abc_-',
  );
  assert.equal(verificationTokenOf('v1.a.b.c'), 'v1.a.b.c');
  assert.equal(verificationTokenOf(''), null);
  assert.equal(verificationTokenOf('#'), null);
  assert.equal(verificationTokenOf('#a b'), null);
  assert.equal(verificationTokenOf(`#${'a'.repeat(513)}`), null);
});

await test('the time of an invitation reads in days or in hours', () => {
  assert.deepEqual([24, 168, 1, 36].map(lifetimeWords), [
    '1 day',
    '7 days',
    '1 hour',
    '36 hours',
  ]);
});

await test('a refused open policy names each missing part in words', () => {
  assert.equal(
    openRegistrationMissingText(['legal-documents']),
    'Anybody can sign up only when the installation has the terms and the privacy notice. Open the Legal documents page to set this up.',
  );
  assert.equal(
    openRegistrationMissingText(['mail', 'legal-documents']),
    'Anybody can sign up only when the installation has a mail server and the terms and the privacy notice. Open the Mail page and the Legal documents page to set this up.',
  );
  // Open registration needs no address for published pages, so the page never
  // sends the administrator to the operator for one.
  assert.doesNotMatch(
    openRegistrationMissingText(['mail', 'legal-documents']),
    /published|operator/,
  );
});

await test('a refusal names its missing parts, and anything else names none', () => {
  assert.deepEqual(
    missingPartsOf({ code: 'x', missing: ['mail', 3, 'legal-documents'] }),
    ['mail', 'legal-documents'],
  );
  assert.deepEqual(missingPartsOf({ code: 'x' }), []);
  assert.deepEqual(missingPartsOf(null), []);
});

await test('a reset link carries its token in the fragment', () => {
  assert.equal(
    resetTokenOf('#Zk3bV9qLw2Xy7Tn4Rp8Hd1Ms'),
    'Zk3bV9qLw2Xy7Tn4Rp8Hd1Ms',
  );
  assert.equal(resetTokenOf('abc_-123'), 'abc_-123');
  assert.equal(resetTokenOf(''), null);
  assert.equal(resetTokenOf('#'), null);
  assert.equal(resetTokenOf('#a b'), null);
  assert.equal(resetTokenOf(`#${'a'.repeat(513)}`), null);
});

await test('decimal values that round to the next unit use that unit', () => {
  assert.equal(formatBytes(999_499), '999 KB');
  assert.equal(formatBytes(999_500), '1 MB');
  assert.equal(formatBytes(1_000_000), '1 MB');
  assert.equal(formatBytes(10_000_000_000), '10 GB');
  assert.equal(formatBytes(50_000_000_000), '50 GB');
  assert.equal(formatBytes(5 * 1024 ** 3), '5.4 GB');
});

await test('verification recovery does not offer signup when registration is closed', () => {
  assert.deepEqual(verificationRecoveryOf('registration_closed'), {
    path: '/login',
    label: 'Go to sign in',
  });
  assert.deepEqual(verificationRecoveryOf('verification_invalid'), {
    path: '/signup',
    label: 'Get a new link',
  });
});

await test('verification document titles match each visible outcome', () => {
  assert.equal(verificationTitleOf('verified'), 'Email verified');
  assert.equal(
    verificationTitleOf('invalid', 'registration_closed'),
    'New accounts are closed',
  );
  assert.equal(
    verificationTitleOf('invalid', 'verification_invalid'),
    'This link no longer works',
  );
  assert.equal(verificationTitleOf('password'), 'Set your password');
  assert.equal(verificationTitleOf('loading'), 'Check your email');
  assert.equal(verificationTitleOf('unreachable'), 'Check your email');
});
