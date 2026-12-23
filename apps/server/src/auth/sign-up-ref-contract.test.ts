/**
 * The channel tag of a sign-up in the contract against the one of the core.
 * The core drops a bad tag and the contract refuses it, so the two must agree
 * on what a tag is, for the sign-up by email and the sign-in with Google.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { requestValidator } from '@tidynotebook/api-contract';
import { readSignUpRef } from '@tidynotebook/core';

const signUp = requestValidator('signUpAccount', 'body');
const provider = requestValidator('signInWithProvider', 'body');

await test('both sign-up requests take exactly the tags of the core', () => {
  assert.ok(signUp !== null && signUp !== undefined);
  assert.ok(provider !== null && provider !== undefined);
  for (const ref of [
    'hn',
    'reddit-selfhosted',
    'r2',
    'a'.repeat(32),
    'a'.repeat(33),
    '',
    'HN',
    '1hn',
    '-hn',
    'hacker_news',
    'person@example.com',
    'hn\n',
    null,
  ]) {
    const valid = readSignUpRef(ref) !== null;
    const name = JSON.stringify(ref);
    assert.equal(
      signUp({
        email: 'person@example.com',
        proof: { challenge: 'challenge', solution: 'solution' },
        ref,
      }),
      valid,
      name,
    );
    assert.equal(
      provider({
        provider: 'google',
        callbackURL: '/',
        errorCallbackURL: '/login?ref=hn',
        additionalData: { ref },
      }),
      valid,
      name,
    );
  }
});

await test('a sign-up without a tag stays valid, and Google state takes no other data', () => {
  assert.equal(
    signUp?.({
      email: 'person@example.com',
      proof: { challenge: 'challenge', solution: 'solution' },
    }),
    true,
  );
  assert.equal(
    provider?.({
      provider: 'google',
      callbackURL: '/',
      errorCallbackURL: '/login',
      additionalData: { note: 'text' },
    }),
    false,
  );
});
