/** The facts and choices of MCP consent. No client claim is identity. */
import type { Account, OAuthPublicClient } from '@tidynotebook/api-client';
import {
  oauthClientIdentity,
  oauthAreas,
  oauthRedirectAddress,
  oauthScopeAllowed,
} from '@tidynotebook/core';
import { claimedAppName } from './connected-apps.ts';
import { oauthInvalidMessage, oauthSignInAddress } from './oauth-entry.ts';
import { queryValue, queryValues } from './address-query.ts';
import { waitsForConsent } from './legal-wait.ts';
import { unlockSentence } from './locked-words.ts';
import { signInRoute } from './sign-in-return.ts';
import { signUpRefOf, withSignUpRef } from './sign-up-ref.ts';

export type AreaAccess = 'none' | 'read' | 'write';
export type OAuthAccess = Readonly<
  Record<(typeof oauthAreas)[number], AreaAccess>
>;
export const oauthAccessChoices = [
  { value: 'none', label: 'No access' },
  { value: 'read', label: 'Read' },
  { value: 'write', label: 'Read and write' },
] as const;

/** What the app can do with each choice. */
export const oauthAccessTexts: Readonly<
  Record<keyof OAuthAccess, Readonly<Record<AreaAccess, string>>>
> = {
  notes: {
    none: 'The app cannot see your notes.',
    read: 'Find and read notes.',
    write: 'Read, create, change and move notes to Trash.',
  },
  tasks: {
    none: 'The app cannot see your tasks.',
    read: 'Find and read tasks.',
    write: 'Read, create, change and complete tasks, and set reminders.',
  },
};

export function oauthAreaAccess(scopes: readonly string[]): OAuthAccess {
  const level = (area: string): AreaAccess =>
    !scopes.includes(area + ':read')
      ? 'none'
      : scopes.includes(area + ':write')
        ? 'write'
        : 'read';
  return { notes: level('notes'), tasks: level('tasks') };
}

export function initialOAuthAccess(
  requested: OAuthAccess,
  previous: readonly string[],
): OAuthAccess {
  const prior = oauthAreaAccess(previous);
  function level(area: keyof OAuthAccess) {
    return requested[area] === 'write' && prior[area] === 'read'
      ? 'read'
      : requested[area];
  }
  return { notes: level('notes'), tasks: level('tasks') };
}

export type OAuthRequest = {
  /** The original query, without the leading question mark. Never serialize it again. */
  readonly query: string;
  readonly clientId: string;
  readonly redirect: string;
  readonly scopes: readonly string[];
  readonly requested: OAuthAccess;
};

/** Parse only what the page needs. The server checks the signature on each answer. */
export function oauthRequest(search: string): OAuthRequest | null {
  const query = search.startsWith('?') ? search.slice(1) : search;
  if (query.length === 0 || query.length > 4096) return null;
  const required = ['client_id', 'redirect_uri', 'scope', 'sig', 'exp'];
  if (
    required.some(
      (key) => queryValues(query, key)?.length !== 1 || !queryValue(query, key),
    )
  )
    return null;
  const clientId = queryValue(query, 'client_id') ?? '';
  const redirect = queryValue(query, 'redirect_uri') ?? '';
  const scope = queryValue(query, 'scope') ?? '';
  if (
    !oauthScopeAllowed(scope) ||
    oauthRedirectAddress(redirect).kind === 'invalid'
  )
    return null;
  return {
    query,
    clientId,
    redirect,
    scopes: scope.split(' '),
    requested: oauthAreaAccess(scope.split(' ')),
  };
}

/**
 * The sign-in address of the footer, or `null` for none. The link opens the
 * usual sign-in, so a page with the request of an app shows none: the request
 * would be lost there.
 */
export function footerSignInAddress(search: string): string | null {
  return oauthRequest(search) === null
    ? withSignUpRef(signInRoute, signUpRefOf(search))
    : null;
}

export type OAuthConsentFacts = {
  readonly claimedName: string;
  readonly clientHost: string | null;
  readonly redirectHost: string | null;
  readonly localWarning: string | null;
  readonly requested: OAuthAccess;
  readonly duration: string;
};

/** Identity comes from the CIMD address, never from a name, logo, or client_uri. */
export function oauthConsentFacts(
  request: OAuthRequest,
  client: OAuthPublicClient,
): OAuthConsentFacts | null {
  if (client.client_id !== request.clientId) return null;
  const target = oauthRedirectAddress(request.redirect);
  const identity = oauthClientIdentity(client.client_id);
  if (target.kind === 'invalid' || identity.kind === 'invalid') return null;
  return {
    claimedName: claimedAppName(client.client_name) || 'No name given',
    clientHost: identity.kind === 'cimd' ? identity.host : null,
    redirectHost: target.kind === 'web' ? target.host : null,
    localWarning:
      target.kind === 'native' || target.loopback
        ? 'Your answer goes to an app on this computer.'
        : null,
    requested: request.requested,
    duration: request.scopes.includes('offline_access')
      ? 'This app stays connected until you remove it in Settings, API keys and apps, or until nobody uses it for one year.'
      : 'This app stays connected for one hour. You can remove it before that in Settings, API keys and apps.',
  };
}

/** Keep requested background access when the person removes write access. */
export function oauthAcceptedScope(
  request: OAuthRequest,
  access: OAuthAccess,
): string {
  const allowed = request.scopes.filter((scope) =>
    oauthAreas.some(
      (area) =>
        (scope === area + ':read' && access[area] !== 'none') ||
        (scope === area + ':write' && access[area] === 'write'),
    ),
  );
  if (!allowed.length) return '';
  return request.scopes
    .filter((scope) => scope === 'offline_access' || allowed.includes(scope))
    .join(' ');
}

export type OAuthPageStep =
  | { readonly kind: 'wait' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'sign-in'; readonly address: string }
  | { readonly kind: 'locked'; readonly message: string }
  | { readonly kind: 'terms' }
  | { readonly kind: 'ready'; readonly request: OAuthRequest };

/**
 * Consent needs a live session, an active account and the current terms. The
 * signed request stays whole in each step, so the person comes back to it.
 */
export function oauthPageStep(
  session: {
    readonly status: 'loading' | 'signed-in' | 'signed-out';
    readonly account: Pick<
      Account,
      'controls' | 'accountPortal' | 'supportLock' | 'consentRequired'
    > | null;
  },
  search: string,
): OAuthPageStep {
  if (session.status === 'loading') return { kind: 'wait' };
  const request = oauthRequest(search);
  if (request === null) return { kind: 'invalid' };
  if (session.status === 'signed-out' || session.account === null)
    return { kind: 'sign-in', address: oauthSignInAddress(request.query) };
  if (session.account.controls.standing === 'locked')
    return {
      kind: 'locked',
      message: `Your account is locked. ${unlockSentence(session.account)}`,
    };
  if (waitsForConsent(session.account)) return { kind: 'terms' };
  return { kind: 'ready', request };
}

/** OAuth descriptions are protocol values. Only the agreed grant limit has page copy. */
export function oauthFailureMessage(error: unknown, status: number): string {
  if (error !== null && typeof error === 'object') {
    const fields = Object.fromEntries(Object.entries(error));
    if (
      fields['error'] === 'invalid_request' &&
      fields['error_description'] === 'oauth_grant_limit'
    )
      return 'This account has too many connected apps. Open Settings and remove an app, then try again.';
  }
  return status === 0 || status >= 500 || status === 429
    ? 'The request did not finish. Check your connection, then go back to the client and connect again.'
    : oauthInvalidMessage;
}
