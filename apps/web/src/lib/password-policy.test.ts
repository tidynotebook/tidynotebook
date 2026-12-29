import assert from 'node:assert/strict';
import test from 'node:test';
import {
  differentPasswords,
  newPasswordError,
  maxPasswordLength,
  minPasswordLength,
  passwordProblem,
  passwordRule,
} from './password-policy.ts';

await test('the stated rule names the length that the check enforces', () => {
  assert.equal(passwordRule, 'Use at least 15 characters.');
  assert.ok(passwordRule.includes(String(minPasswordLength)));
});

await test('a password of the shortest accepted length passes', () => {
  assert.equal(passwordProblem('a'.repeat(minPasswordLength)), null);
});

await test('one character short is refused in the words of the rule', () => {
  assert.equal(
    passwordProblem('a'.repeat(minPasswordLength - 1)),
    'Too short. Use at least 15 characters.',
  );
});

await test('an empty password is refused where a password is needed', () => {
  assert.equal(passwordProblem(''), 'Too short. Use at least 15 characters.');
});

await test('a password of the longest accepted length passes', () => {
  assert.equal(passwordProblem('a'.repeat(maxPasswordLength)), null);
});

await test('one character too long is refused and names no code', () => {
  const problem = passwordProblem('a'.repeat(maxPasswordLength + 1));
  assert.equal(problem, 'Too long. Use no more than 512 characters.');
});

await test('a new password gives its error also when its second field is empty', () => {
  const long = 'a'.repeat(minPasswordLength);
  assert.equal(newPasswordError('', 'x'), '');
  assert.equal(newPasswordError('short', ''), passwordProblem('short'));
  assert.equal(newPasswordError(long, ''), '');
  assert.equal(newPasswordError(long, long), '');
  assert.equal(newPasswordError(long, 'other'), differentPasswords);
});
