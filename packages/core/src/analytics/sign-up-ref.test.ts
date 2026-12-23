import assert from 'node:assert/strict';
import test from 'node:test';
import { checkAnalyticsEvent } from './validate.ts';
import { linkRef, noSignUpRef, readSignUpRef } from './sign-up-ref.ts';

const longest = `a${'b'.repeat(31)}`;

const refused: readonly unknown[] = [
  '',
  'HN',
  '-hn',
  '1hn',
  '5551234567',
  'hn ',
  'hn\n',
  'hacker_news',
  'person@example.com',
  'https://example.com',
  'caf\u00e9',
  `${longest}c`,
  undefined,
  null,
  7,
  ['hn'],
];

await test('a tag has lower case letters, digits and hyphens after a letter', () => {
  for (const ref of ['hn', 'reddit-selfhosted', 'r2', 'x', longest])
    assert.equal(readSignUpRef(ref), ref);
  for (const ref of refused)
    assert.equal(readSignUpRef(ref), null, JSON.stringify(ref));
});

await test('a link counts for its ref, and for its utm_source only without a usable ref', () => {
  const cases: readonly [string | null, string | null, string | null][] = [
    ['hn', null, 'hn'],
    ['reddit', 'newsletter', 'reddit'],
    [null, 'newsletter', 'newsletter'],
    ['', 'newsletter', 'newsletter'],
    ['person@example.com', 'newsletter', 'newsletter'],
    [null, 'chatgpt.com', 'chatgpt-com'],
    ['Hacker_News', null, 'hacker-news'],
    ['two words', null, 'two-words'],
    [null, 'person@example.com', null],
    [null, null, null],
  ];
  for (const [ref, utmSource, tag] of cases)
    assert.equal(linkRef({ ref, utmSource }), tag, `${ref} ${utmSource}`);
});

await test('a visit of the public site takes the same tag as a sign-up', () => {
  assert.equal(checkAnalyticsEvent('site.visited', { ref: 'hn' }).ok, true);
  assert.deepEqual(checkAnalyticsEvent('site.visited', { ref: 'HN' }), {
    ok: false,
    problem: 'invalid_value',
  });
});

await test('the sign-up event takes a tag or none, and no other text', () => {
  for (const ref of ['hn', longest, noSignUpRef])
    assert.equal(
      checkAnalyticsEvent('account.signed_up', { method: 'open', ref }).ok,
      true,
      ref,
    );
  for (const ref of refused)
    assert.deepEqual(
      checkAnalyticsEvent('account.signed_up', { method: 'open', ref }),
      { ok: false, problem: 'invalid_value' },
      JSON.stringify(ref),
    );
  assert.deepEqual(
    checkAnalyticsEvent('account.signed_up', { method: 'open' }),
    {
      ok: false,
      problem: 'missing_property',
    },
  );
});
