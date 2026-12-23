import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountButtonFailureOf,
  providerFailureOf,
  providerSignInBody,
} from './provider-sign-in.ts';
import { oauthInvalidMessage } from './oauth-entry.ts';

await test('a sign-in for a connected app sends the signed request and no path or tag of the page', () => {
  const query = 'client_id=a&state=b+c&sig=d%2B';
  assert.deepEqual(
    providerSignInBody({
      callbackURL: '/w/1',
      signUpRef: 'hn',
      oauthQuery: query,
    }),
    {
      provider: 'google',
      callbackURL: '/oauth/sign-in',
      errorCallbackURL: '/oauth/sign-in',
      oauth_query: query,
    },
  );
  assert.deepEqual(
    providerSignInBody({ callbackURL: '/w/1', signUpRef: 'hn' }),
    {
      provider: 'google',
      callbackURL: '/w/1',
      errorCallbackURL: '/login?ref=hn',
      additionalData: { ref: 'hn' },
    },
  );
});

await test('an expired or changed request sends the person back to the app', () => {
  assert.equal(
    accountButtonFailureOf('oauth_request_invalid'),
    oauthInvalidMessage,
  );
});

await test('no error member names no failure', () => {
  assert.equal(providerFailureOf(''), null);
  assert.equal(providerFailureOf('?next=%2Fnotes'), null);
});

await test('each refusal of the server has its own sentence', () => {
  const codes = [
    'registration_closed',
    'email_not_verified',
    'mailbox_taken',
    'account_not_linked',
    'account_unavailable',
    'ACCOUNT_UNAVAILABLE',
    'access_denied',
  ];
  const other = providerFailureOf('?error=state_mismatch');
  for (const code of codes) {
    const sentence = providerFailureOf(`?error=${code}`);
    assert.ok(sentence !== null && sentence !== '');
    assert.notEqual(sentence, other);
  }
});

await test('an unknown code, and a name of the object prototype, read as the general failure', () => {
  const other = providerFailureOf('?error=state_mismatch');
  assert.equal(other, 'The sign-in with Google did not finish. Try again.');
  assert.equal(providerFailureOf('?error=constructor'), other);
  assert.equal(providerFailureOf('?error=toString'), other);
  assert.equal(providerFailureOf('?error='), other);
});

await test('a refusal of the account button reads like the same refusal of the redirect flow', () => {
  const pairs = [
    ['registration_closed', 'registration_closed'],
    ['provider_address_unverified', 'email_not_verified'],
    ['mailbox_taken', 'mailbox_taken'],
    ['provider_account_not_linked', 'account_not_linked'],
    ['account_unavailable', 'account_unavailable'],
  ] as const;
  for (const [problem, redirect] of pairs)
    assert.equal(
      accountButtonFailureOf(problem),
      providerFailureOf(`?error=${redirect}`),
    );
  const other = providerFailureOf('?error=state_mismatch');
  assert.equal(accountButtonFailureOf('unauthenticated'), other);
  assert.equal(accountButtonFailureOf(null), other);
  assert.equal(accountButtonFailureOf('constructor'), other);
});

await test('mailbox_taken says that the inbox has an account with a different address', () => {
  assert.equal(
    providerFailureOf('?error=mailbox_taken'),
    'Your inbox already has a Tidy Notebook account with a different address, for example with other dots or a + tag. Sign in with that address and its password.',
  );
});
