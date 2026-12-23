import assert from 'node:assert/strict';
import test from 'node:test';
import {
  signUpMailPaused,
  signUpMailPausedSentence,
} from './sign-up-problem.ts';

await test('only a sign-up whose message cannot go is paused', () => {
  assert.equal(
    signUpMailPaused({ status: 429, code: 'sign_ups_paused' }),
    true,
  );
  assert.equal(signUpMailPaused({ status: 429, code: 'rate_limited' }), false);
  assert.equal(signUpMailPaused(undefined), false);
});

await test('a paused sign-up names Google only when the page offers it', () => {
  assert.match(signUpMailPausedSentence(true), /Continue with Google/);
  assert.doesNotMatch(signUpMailPausedSentence(false), /Google/);
});
