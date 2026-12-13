import assert from 'node:assert/strict';
import test from 'node:test';
import { providerFailureOf } from './provider-sign-in.ts';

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

await test('mailbox_taken says that the inbox has an account with a different address', () => {
  assert.equal(
    providerFailureOf('?error=mailbox_taken'),
    'Your inbox already has a Tidy Notebook account with a different address, for example with other dots or a + tag. Sign in with that address and its password.',
  );
});
