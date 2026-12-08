/**
 * Server-only Better Auth calls for one browser's registration continuation.
 * The verification link keeps its existing format and idempotence. A separate
 * short-lived cookie proves that this browser also started this exact signup.
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  createAuthEndpoint,
  getSessionFromCtx,
  isAPIError,
} from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import type { BetterAuthPlugin } from 'better-auth';
import type { GenericEndpointContext } from '@better-auth/core';
import { hostName } from '../plugins/host.ts';

export const registrationContinuationSeconds = 15 * 60;

/** These headers are set by the trusted caller, never read from the client. */
export const pendingRegistrationUserHeader =
  'x-notesapp-pending-registration-user';
export const verifiedRegistrationUserHeader =
  'x-notesapp-verified-registration-user';

function identifierOf(proof: string): string {
  return `notesapp-registration:${createHash('sha256').update(proof).digest('hex')}`;
}

/** The record that names the proof of one pending user, so it can be revoked. */
function userIndexOf(userId: string): string {
  return `notesapp-registration-user:${createHash('sha256').update(userId).digest('hex')}`;
}

const proofPattern = /^[A-Za-z0-9_-]{43}$/;

/**
 * Whether the host of a request names this computer, which no other host
 * reaches. It reads the host with the parser of the Host check, which already
 * refused a host that the server does not serve, so both read one name.
 */
function loopbackHost(host: string | null | undefined): boolean {
  // A fully qualified name ends with a dot, and it names the same host.
  const name = hostName(host ?? undefined).replace(/\.$/, '');
  return (
    name === 'localhost' ||
    name.endsWith('.localhost') ||
    name === '[::1]' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(name)
  );
}

/**
 * The cookie of the proof, or `null` when this origin cannot keep one safe.
 * Over HTTPS it has the `__Host-` prefix, so the browser takes it only from
 * this exact host, with `Path=/` and no `Domain`, and a sibling host cannot
 * plant one. A cookie of an older name counts as absent. A request to a named
 * host over plain HTTP gets no cookie, so a link always asks for a password
 * there, also when the canonical origin is a loopback address. A request to a
 * loopback host keeps the cookie for a local installation.
 */
function continuationCookie(ctx: GenericEndpointContext) {
  const made = ctx.context.createAuthCookie('registration_continuation', {
    maxAge: registrationContinuationSeconds,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
  const { domain: _domain, ...attributes } = made.attributes;
  const secure = attributes.secure === true;
  if (!secure && !loopbackHost(ctx.headers?.get('host'))) return null;
  return {
    name: secure ? `__Host-${made.name.replace(/^__Secure-/, '')}` : made.name,
    attributes: { ...attributes, path: '/' },
  };
}

/** No URL is assigned to these endpoints, so only the server API can call them. */
export function registrationContinuationPlugin() {
  return {
    id: 'notesapp-registration-continuation',
    endpoints: {
      beginRegistrationContinuation: createAuthEndpoint(
        { method: 'POST' },
        async (ctx) => {
          const proof = randomBytes(32).toString('base64url');
          const cookie = continuationCookie(ctx);
          const userId = ctx.headers?.get(pendingRegistrationUserHeader) ?? '';
          const expiresAt = new Date(
            Date.now() + registrationContinuationSeconds * 1000,
          );
          // Every accepted signup, including a known address, does the same
          // storage and cookie work. The public answer cannot expose existence.
          // An empty user names a proof that no verification matches.
          await ctx.context.internalAdapter.createVerificationValue({
            identifier: identifierOf(proof),
            value: userId,
            expiresAt,
          });
          await ctx.context.internalAdapter.createVerificationValue({
            identifier: userIndexOf(
              userId === '' ? randomBytes(32).toString('base64url') : userId,
            ),
            value: identifierOf(proof),
            expiresAt,
          });
          if (cookie !== null)
            ctx.setCookie(cookie.name, proof, cookie.attributes);
          return ctx.json({ accepted: true });
        },
      ),
      // Answers whether this browser started the signup of one pending user.
      // It changes nothing, so the later completion still consumes the proof.
      checkRegistrationContinuation: createAuthEndpoint(
        { method: 'POST' },
        async (ctx) => {
          const cookie = continuationCookie(ctx);
          if (cookie === null) return ctx.json({ matches: false });
          const proof = ctx.getCookie(cookie.name);
          const userId = ctx.headers?.get(verifiedRegistrationUserHeader);
          if (!proof || !proofPattern.test(proof) || !userId)
            return ctx.json({ matches: false });
          const pending =
            await ctx.context.internalAdapter.findVerificationValue(
              identifierOf(proof),
            );
          return ctx.json({
            matches:
              pending !== null &&
              pending.expiresAt.getTime() > Date.now() &&
              pending.value === userId,
          });
        },
      ),
      completeRegistrationContinuation: createAuthEndpoint(
        { method: 'POST' },
        async (ctx) => {
          const cookie = continuationCookie(ctx);
          if (cookie === null) return ctx.json({ signedIn: false });
          const proof = ctx.getCookie(cookie.name);
          const userId = ctx.headers?.get(verifiedRegistrationUserHeader);
          if (!proof || !proofPattern.test(proof) || !userId)
            return ctx.json({ signedIn: false });
          const identifier = identifierOf(proof);
          const pending =
            await ctx.context.internalAdapter.findVerificationValue(identifier);
          if (pending === null || pending.expiresAt.getTime() <= Date.now()) {
            ctx.setCookie(cookie.name, '', { ...cookie.attributes, maxAge: 0 });
            return ctx.json({ signedIn: false });
          }
          // A different link cannot consume this browser's pending signup.
          if (pending.value !== userId) return ctx.json({ signedIn: false });
          const user = await ctx.context.internalAdapter.findUserById(userId);
          if (user === null || !user.emailVerified)
            return ctx.json({ signedIn: false });
          const consumed =
            await ctx.context.internalAdapter.consumeVerificationValue(
              identifier,
            );
          ctx.setCookie(cookie.name, '', { ...cookie.attributes, maxAge: 0 });
          if (consumed === null || consumed.value !== userId)
            return ctx.json({ signedIn: false });
          // Consume even when another account is already signed in, so this
          // link cannot silently sign the browser in after a later sign-out.
          if (
            await getSessionFromCtx(ctx, {
              disableCookieCache: true,
              disableRefresh: true,
            })
          )
            return ctx.json({ signedIn: false });
          // This adapter runs the normal enabled-account hook and owns the
          // session lifetime, random token and Secure/HttpOnly cookie format.
          const session = await ctx.context.internalAdapter
            .createSession(userId)
            .catch((error: unknown) => {
              // Some server profiles rethrow library API errors. A refused
              // account still needs the safe password-sign-in fallback.
              if (isAPIError(error) && error.statusCode === 403) return null;
              throw error;
            });
          if (session === null) return ctx.json({ signedIn: false });
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ signedIn: true });
        },
      ),
      // Removes the proof of one pending user, wherever its browser is. A
      // verification that sets a new password calls it, so the browser of the
      // sign-up cannot use its proof later.
      revokeRegistrationContinuation: createAuthEndpoint(
        { method: 'POST' },
        async (ctx) => {
          const userId = ctx.headers?.get(verifiedRegistrationUserHeader);
          if (!userId) return ctx.json({ revoked: false });
          const index = userIndexOf(userId);
          const entry =
            await ctx.context.internalAdapter.findVerificationValue(index);
          if (entry !== null)
            await ctx.context.internalAdapter.deleteVerificationByIdentifier(
              entry.value,
            );
          await ctx.context.internalAdapter.deleteVerificationByIdentifier(
            index,
          );
          return ctx.json({ revoked: entry !== null });
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}
