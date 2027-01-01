import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  RegistrationPolicy,
  RegistrationRequest,
} from '@tidynotebook/core';
import {
  googleAccountButtonClientId,
  googleRedirectUri,
  readGoogleConfig,
} from './google.ts';
import {
  providerSignIn,
  type ProviderSignInDependencies,
} from './provider-sign-in.ts';

const clientId = '1234-abcd.apps.googleusercontent.com';
const secretName = 'TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET';

await test('the sign-in with Google is off unless both values are set', () => {
  assert.deepEqual(readGoogleConfig({}, secretName), {
    ok: true,
    config: null,
  });
  assert.deepEqual(
    readGoogleConfig(
      {
        TIDYNOTEBOOK_GOOGLE_CLIENT_ID: '',
        TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET: '',
      },
      secretName,
    ),
    { ok: true, config: null },
  );
  assert.deepEqual(
    readGoogleConfig(
      {
        TIDYNOTEBOOK_GOOGLE_CLIENT_ID: clientId,
        TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET: 'GOCSPX-secret',
      },
      secretName,
    ),
    {
      ok: true,
      config: { clientId, clientSecret: 'GOCSPX-secret', accountButton: false },
    },
  );
});

await test('the account button is off unless the operator turns it on with Google sign-in', () => {
  const read = (button?: string) =>
    readGoogleConfig(
      {
        TIDYNOTEBOOK_GOOGLE_CLIENT_ID: clientId,
        TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET: 'GOCSPX-secret',
        ...(button === undefined
          ? {}
          : { TIDYNOTEBOOK_GOOGLE_ACCOUNT_BUTTON: button }),
      },
      secretName,
    );
  const unset = read();
  assert.equal(
    googleAccountButtonClientId(unset.ok ? unset.config : null),
    null,
  );
  const on = read('true');
  assert.equal(googleAccountButtonClientId(on.ok ? on.config : null), clientId);
  const off = read('false');
  assert.equal(googleAccountButtonClientId(off.ok ? off.config : null), null);
  // Without Google sign-in, the variable turns nothing on.
  const none = readGoogleConfig(
    { TIDYNOTEBOOK_GOOGLE_ACCOUNT_BUTTON: 'true' },
    secretName,
  );
  assert.equal(googleAccountButtonClientId(none.ok ? none.config : null), null);
});

await test('one value without the other stops the server, and a message holds no value', () => {
  const onlyId = readGoogleConfig(
    { TIDYNOTEBOOK_GOOGLE_CLIENT_ID: clientId },
    'TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET_FILE',
  );
  assert.equal(onlyId.ok, false);
  const idIssues = onlyId.ok ? [] : onlyId.issues;
  assert.equal(idIssues.length, 1);
  assert.match(idIssues[0] ?? '', /^TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET_FILE:/);

  const wrong = readGoogleConfig(
    {
      TIDYNOTEBOOK_GOOGLE_CLIENT_ID: 'not-a-client',
      TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET: 'has space',
    },
    secretName,
  );
  assert.equal(wrong.ok, false);
  const issues = wrong.ok ? [] : wrong.issues;
  assert.equal(issues.length, 2);
  assert.match(issues[0] ?? '', /^TIDYNOTEBOOK_GOOGLE_CLIENT_ID:/);
  assert.match(issues[1] ?? '', /^TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET:/);
  const text = issues.join(' ');
  assert.ok(!text.includes('not-a-client'));
  assert.ok(!text.includes('has space'));
});

await test('the redirect URI is the callback of the origin', () => {
  assert.equal(
    googleRedirectUri('https://notes.example.com'),
    'https://notes.example.com/api/auth/callback/google',
  );
});

/** An installation with identity users and accounts in memory. */
function installation() {
  const accounts = new Map<string, string>();
  const made: string[] = [];
  const taken = new Set<string>();
  const locks: string[] = [];
  let policy: RegistrationPolicy = 'open';
  const dependencies: ProviderSignInDependencies = {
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
    onAccountMade: (accountId) => {
      made.push(accountId);
    },
  };
  return {
    rules: providerSignIn(dependencies),
    accounts,
    made,
    taken,
    locks,
    closeRegistration: () => {
      policy = 'invitation';
    },
  };
}

/** What the request of a sign-in with no channel tag says. */
const origin = { headers: undefined, ref: null };

const verified = { email: 'person@example.com', emailVerified: true };

await test('a verified Google address of an open installation makes one account', async () => {
  const place = installation();
  assert.equal(await place.rules.admit(verified), null);
  assert.equal(
    await place.rules.register('google-user', verified, origin),
    null,
  );
  const accountId = place.accounts.get('google-user');
  assert.ok(accountId !== undefined);
  assert.deepEqual(place.made, [accountId]);
  assert.equal(place.locks.length, 1);
});

await test('Google makes no account for an address that it did not verify', async () => {
  const place = installation();
  const unverified = { email: 'person@example.com', emailVerified: false };
  assert.equal(await place.rules.admit(unverified), 'email_not_verified');
  assert.equal(
    await place.rules.register('google-user', unverified, origin),
    'email_not_verified',
  );
  assert.equal(place.accounts.size, 0);
  assert.deepEqual(place.made, []);
});

await test('an invitation installation makes no account for a new Google identity', async () => {
  const place = installation();
  place.closeRegistration();
  assert.equal(await place.rules.admit(verified), 'registration_closed');
  assert.equal(
    await place.rules.register('google-user', verified, origin),
    'registration_closed',
  );
  assert.equal(place.accounts.size, 0);
});

await test('a policy that closes after the user is written still makes no account', async () => {
  const place = installation();
  assert.equal(await place.rules.admit(verified), null);
  place.closeRegistration();
  assert.equal(
    await place.rules.register('google-user', verified, origin),
    'registration_closed',
  );
  assert.equal(place.accounts.size, 0);
  assert.deepEqual(place.made, []);
});

await test('another spelling of a mailbox that has an account makes no account', async () => {
  const place = installation();
  place.taken.add('person@example.com');
  assert.equal(await place.rules.admit(verified), 'mailbox_taken');
  assert.equal(
    await place.rules.register('google-user', verified, origin),
    'mailbox_taken',
  );
  assert.equal(place.accounts.size, 0);
});

await test('an identity user that has an account never gets a second one', async () => {
  const place = installation();
  place.accounts.set('google-user', 'disabled-account');
  assert.equal(
    await place.rules.register('google-user', verified, origin),
    'account_unavailable',
  );
  assert.equal(place.accounts.get('google-user'), 'disabled-account');
  assert.deepEqual(place.made, []);
});
