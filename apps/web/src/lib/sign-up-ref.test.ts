import assert from 'node:assert/strict';
import test from 'node:test';
import { signUpRefOf, withSignUpRef } from './sign-up-ref.ts';

await test('the address of the page names the channel tag', () => {
  assert.equal(signUpRefOf('?ref=hn'), 'hn');
  assert.equal(
    signUpRefOf('?next=%2Fnotes&ref=reddit-selfhosted'),
    'reddit-selfhosted',
  );
  assert.equal(signUpRefOf('?ref=HN'), 'hn');
  assert.equal(signUpRefOf('?utm_source=chatgpt.com'), 'chatgpt-com');
  assert.equal(signUpRefOf('?utm_source=mail&ref=hn'), 'hn');
});

await test('a missing or a bad tag counts as none', () => {
  for (const search of [
    '',
    '?next=%2F',
    '?ref=',
    '?ref',
    '?ref=%E0%A4%A',
    '?ref=person%40example.com',
    '?ref=caf%C3%A9',
    `?ref=${'a'.repeat(33)}`,
  ])
    assert.equal(signUpRefOf(search), null, search);
});

await test('a link between the pages keeps the tag', () => {
  assert.equal(withSignUpRef('/login', 'hn'), '/login?ref=hn');
  assert.equal(
    signUpRefOf('?ref=hn'),
    signUpRefOf(withSignUpRef('/signup', 'hn').slice('/signup'.length)),
  );
  assert.equal(withSignUpRef('/signup', null), '/signup');
});
