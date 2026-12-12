import assert from 'node:assert/strict';
import test from 'node:test';
import { signUpProblemSentence } from './sign-up-problem.ts';

await test('a paused sign-up says when to try again', () => {
  assert.equal(
    signUpProblemSentence({ status: 429, code: 'sign_ups_paused' }),
    'Sign-ups are paused for today. Try again tomorrow.',
  );
});

await test('another refusal keeps the common problem sentence', () => {
  assert.equal(
    signUpProblemSentence({ status: 429, code: 'rate_limited' }),
    null,
  );
  assert.equal(signUpProblemSentence(undefined), null);
});
