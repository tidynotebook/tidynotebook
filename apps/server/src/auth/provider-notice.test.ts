import assert from 'node:assert/strict';
import test from 'node:test';
import { createProviderNotice, providerNoticePath } from './provider-notice.ts';
import {
  createProviderNoticeSeal,
  createWorkspaceInvitationSeal,
} from './seal.ts';

const secret = 'a-test-secret-of-the-server-0123456789';
const address = 'a.person+notes@gmail.com';
const now = new Date('2026-12-01T10:00:00Z');

function header(name: string, value: string): string {
  return `notesapp_session=x; ${name}=${encodeURIComponent(value)}`;
}

await test('a notice opens to its address in the browser that has the cookie', () => {
  const notice = createProviderNotice(createProviderNoticeSeal(secret), true);
  const value = notice.valueOf(address, now);
  assert.ok(!value.includes(address));
  assert.equal(notice.read(header(notice.cookieName, value), now), address);
});

await test('a notice opens only before it expires', () => {
  const notice = createProviderNotice(createProviderNoticeSeal(secret), true);
  const value = notice.valueOf(address, now);
  const cookie = header(notice.cookieName, value);
  assert.equal(notice.read(cookie, new Date(now.getTime() + 599_000)), address);
  assert.equal(notice.read(cookie, new Date(now.getTime() + 600_000)), null);
});

await test('a value that the server did not seal for this purpose opens to nothing', () => {
  const notice = createProviderNotice(createProviderNoticeSeal(secret), true);
  const name = notice.cookieName;
  assert.equal(notice.read(undefined, now), null);
  assert.equal(notice.read('', now), null);
  assert.equal(notice.read(header(name, address), now), null);
  const plain = JSON.stringify({ address, expiresAt: now.getTime() + 1000 });
  assert.equal(notice.read(header(name, plain), now), null);
  const otherPurpose = createWorkspaceInvitationSeal(secret).seal(plain);
  assert.equal(notice.read(header(name, otherPurpose), now), null);
  const otherSecret = createProviderNotice(
    createProviderNoticeSeal('another-secret-of-a-server-0123456789'),
    true,
  ).valueOf(address, now);
  assert.equal(notice.read(header(name, otherSecret), now), null);
  const value = notice.valueOf(address, now);
  const changed = `${value.slice(0, -2)}${value.endsWith('AA') ? 'BB' : 'AA'}`;
  assert.equal(notice.read(header(name, changed), now), null);
});

await test('the cookie goes only to the operation that reads it, and never to a script', () => {
  const secure = createProviderNotice(createProviderNoticeSeal(secret), true);
  assert.equal(secure.cookieName, '__Secure-notesapp.provider_notice');
  assert.deepEqual(secure.cookieOptions, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: providerNoticePath,
    maxAge: 600,
  });
  assert.match(secure.clearCookie, /^__Secure-notesapp\.provider_notice=;/);
  assert.match(secure.clearCookie, /; Max-Age=0/);
  assert.match(secure.clearCookie, /; Path=\/api\/sign-in\/provider-notice/);

  const plain = createProviderNotice(createProviderNoticeSeal(secret), false);
  assert.equal(plain.cookieName, 'notesapp.provider_notice');
  assert.equal(plain.cookieOptions.secure, false);
});
