/**
 * The token of a verification link of open registration.
 *
 * The link names one identity user and the instant that it stops. The server
 * signs both with HMAC-SHA256 under a key that HKDF derives from the secret of
 * the server, so nobody can write a token for another user or a later
 * instant. The token names the identity user and not the address: a second
 * sign-up for a pending address replaces its identity user, so every link of
 * the replaced sign-up opens nothing, including a link that went to the
 * address because somebody else signed up with it.
 *
 * The fourth part holds the channel tag of the sign-up (`readSignUpRef` of
 * `@tidynotebook/core`), or a dash for none. The link carries the tag because
 * it can open on another device, and because an expired sign-up then leaves
 * no tag behind in the database. Links of an earlier version named the
 * accepted legal documents in this part. That text starts with an upper case
 * letter, so it never reads as a tag, and such a link still opens.
 */
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { readSignUpRef } from '@tidynotebook/core';

/** The version mark of a token, so a later scheme can sit beside it. */
const tokenVersion = 'v1';

/** The purpose that the key derivation binds, so no other key equals it. */
const keyPurpose = 'notesapp address verification';

/** What a valid token names. */
export type VerificationClaim = {
  readonly authUserId: string;
  /** The channel tag of the sign-up, or `null` for none. */
  readonly ref: string | null;
};

/** Issues and reads the tokens of verification links. */
export type VerificationTokens = {
  /**
   * The token of one identity user, which stops at `expiresAt`, with the
   * channel tag of the sign-up.
   */
  issue(authUserId: string, expiresAt: Date, ref: string | null): string;
  /** What a valid token names, or `null` for any other value. */
  read(token: string, now: Date): VerificationClaim | null;
};

/** The fourth part of a token with no channel tag. */
const noRef = '-';

/** Builds the tokens of one server secret. */
export function createVerificationTokens(secret: string): VerificationTokens {
  const key = Buffer.from(
    hkdfSync('sha256', secret, 'notesapp', keyPurpose, 32),
  );
  const sign = (body: string): string =>
    createHmac('sha256', key).update(body).digest('base64url');
  return {
    issue(authUserId, expiresAt, ref) {
      const body = `${tokenVersion}.${Buffer.from(authUserId).toString('base64url')}.${String(Math.floor(expiresAt.getTime() / 1000))}.${ref ?? noRef}`;
      return `${body}.${sign(body)}`;
    },
    read(token, now) {
      const parts = token.split('.');
      if (parts.length !== 5) return null;
      const [version, user, expiry, ref, signature] = parts;
      if (
        version !== tokenVersion ||
        user === undefined ||
        expiry === undefined ||
        ref === undefined ||
        signature === undefined ||
        !/^\d{1,12}$/.test(expiry)
      )
        return null;
      const expected = Buffer.from(sign(`${version}.${user}.${expiry}.${ref}`));
      const given = Buffer.from(signature);
      if (given.length !== expected.length || !timingSafeEqual(given, expected))
        return null;
      if (Number(expiry) * 1000 <= now.getTime()) return null;
      const authUserId = Buffer.from(user, 'base64url').toString('utf8');
      return authUserId === '' ? null : { authUserId, ref: readSignUpRef(ref) };
    },
  };
}
