import assert from 'node:assert/strict';
import { createHmac, hkdfSync } from 'node:crypto';
import test from 'node:test';
import { createVerificationTokens } from './verification.ts';

const secret = 'verification-test-secret-0123456789abcdef';
const now = new Date('2026-09-27T12:00:00.000Z');
const later = new Date('2026-09-28T12:00:00.000Z');

await test('a token names its identity user until it stops', () => {
  const tokens = createVerificationTokens(secret);
  const token = tokens.issue('user-abc', later, null);
  assert.match(token, /^[A-Za-z0-9_.-]+$/);
  assert.deepEqual(tokens.read(token, now), {
    authUserId: 'user-abc',
    ref: null,
  });
  assert.equal(tokens.read(token, later), null);
});

await test('a token carries the channel tag of its sign-up under the signature', () => {
  const tokens = createVerificationTokens(secret);
  const token = tokens.issue('user-abc', later, 'hn');
  assert.match(token, /^[A-Za-z0-9_.-]+$/);
  assert.deepEqual(tokens.read(token, now), {
    authUserId: 'user-abc',
    ref: 'hn',
  });
  assert.equal(tokens.read(token.replace('.hn.', '.reddit.'), now), null);
  assert.equal(tokens.read(token.replace('.hn.', '.-.'), now), null);
});

await test('a link of the earlier version with accepted documents still opens', () => {
  const key = Buffer.from(
    hkdfSync('sha256', secret, 'notesapp', 'notesapp address verification', 32),
  );
  const consent = Buffer.from(JSON.stringify(['2026-09', '3'])).toString(
    'base64url',
  );
  const body = `v1.${Buffer.from('user-abc').toString('base64url')}.${String(Math.floor(later.getTime() / 1000))}.${consent}`;
  const signature = createHmac('sha256', key).update(body).digest('base64url');
  assert.deepEqual(
    createVerificationTokens(secret).read(`${body}.${signature}`, now),
    { authUserId: 'user-abc', ref: null },
  );
});

await test('a forged, changed or foreign token names nobody', () => {
  const tokens = createVerificationTokens(secret);
  const token = tokens.issue('user-abc', later, null);
  const [version, user, expiry, consent, signature] = token.split('.');
  const other = Buffer.from('user-xyz').toString('base64url');
  assert.equal(
    tokens.read(`${version}.${other}.${expiry}.${consent}.${signature}`, now),
    null,
  );
  // A consent written in afterwards breaks the signature.
  const written = Buffer.from(JSON.stringify(['1', '1'])).toString('base64url');
  assert.equal(
    tokens.read(`${version}.${user}.${expiry}.${written}.${signature}`, now),
    null,
  );
  assert.equal(
    tokens.read(
      token.replace(`.${expiry}.`, `.${String(Number(expiry) + 3600)}.`),
      now,
    ),
    null,
  );
  assert.equal(
    createVerificationTokens(`${secret}-other`).read(token, now),
    null,
  );
  for (const value of [
    '',
    'v1',
    'v1.a.b',
    `v2.${token.slice(3)}`,
    `${token}.x`,
  ])
    assert.equal(tokens.read(value, now), null, value);
});
