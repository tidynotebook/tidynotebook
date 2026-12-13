/**
 * The address that the sign-in page shows after a refused Google sign-in.
 *
 * A Google sign-in that ends with `mailbox_taken` found an account for
 * another address of the same mailbox. Google verified the address, so the
 * person owns that mailbox, and the address of the other account is no
 * secret from them. The page tells them that address, so they know how to
 * sign in.
 *
 * The callback of that sign-in, and only that callback, sets the notice
 * cookie. The cookie holds the address and an expiry time, sealed with a key
 * of this purpose (`seal.ts`). It is `HttpOnly` and `SameSite=Strict`, and
 * its path is the one operation that reads it. So:
 *
 * - The address reaches only the browser that did the sign-in. The address
 *   of the sign-in page carries only the code of the failure, so a crafted
 *   link cannot make the page show an address or other text.
 * - Nobody can make or change a notice without the secret of the server, and
 *   a notice opens only for `lifetimeSeconds`.
 * - The read clears the cookie, so the address shows once.
 */
import { parseCookies, serializeCookie } from 'better-call';
import type { Seal } from './seal.ts';

/** The path of the operation that reads the notice. */
export const providerNoticePath = '/api/sign-in/provider-notice';

/** How long a notice opens after the refused sign-in. */
const lifetimeSeconds = 600;

/** The options of the notice cookie, as Better Call and Fastify take them. */
type NoticeCookieOptions = {
  readonly httpOnly: true;
  readonly secure: boolean;
  readonly sameSite: 'strict';
  readonly path: string;
  readonly maxAge: number;
};

/** Makes and reads the notice of a refused sign-in. */
export type ProviderNotice = {
  /** The name of the cookie. */
  readonly cookieName: string;
  /** The options of a new cookie. */
  readonly cookieOptions: NoticeCookieOptions;
  /** The sealed value of a notice for `address`, made at `now`. */
  valueOf(address: string, now: Date): string;
  /** The address of the notice in a `Cookie` header at `now`, or `null`. */
  read(cookieHeader: string | undefined, now: Date): string | null;
  /** The `Set-Cookie` value that removes the cookie. */
  readonly clearCookie: string;
};

/** Builds the notice of a refused sign-in for one seal and one origin. */
export function createProviderNotice(
  seal: Seal,
  secure: boolean,
): ProviderNotice {
  // A secure origin gets the `__Secure-` prefix, so a page of a plain HTTP
  // origin cannot set the cookie.
  const cookieName = `${secure ? '__Secure-' : ''}notesapp.provider_notice`;
  const cookieOptions: NoticeCookieOptions = {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: providerNoticePath,
    maxAge: lifetimeSeconds,
  };
  return {
    cookieName,
    cookieOptions,
    valueOf: (address, now) =>
      seal.seal(
        JSON.stringify({
          address,
          expiresAt: now.getTime() + lifetimeSeconds * 1000,
        }),
      ),
    read: (cookieHeader, now) => {
      if (cookieHeader === undefined) return null;
      const sealed = parseCookies(cookieHeader).get(cookieName);
      if (sealed === undefined) return null;
      const opened = seal.open(sealed);
      if (opened === null) return null;
      let notice: unknown;
      try {
        notice = JSON.parse(opened);
      } catch {
        return null;
      }
      if (
        typeof notice !== 'object' ||
        notice === null ||
        !('address' in notice) ||
        !('expiresAt' in notice) ||
        typeof notice.address !== 'string' ||
        typeof notice.expiresAt !== 'number' ||
        notice.expiresAt <= now.getTime()
      )
        return null;
      return notice.address;
    },
    clearCookie: serializeCookie(cookieName, '', {
      ...cookieOptions,
      maxAge: 0,
    }),
  };
}
