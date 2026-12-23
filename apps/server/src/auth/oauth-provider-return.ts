/** The pages of the request of a connected app, around a sign-in. */
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import type { SessionStanding } from '@tidynotebook/storage-server';
import { readProperty } from '../values.ts';
import { accountNeedsConsent, type ConsentAccess } from './actor.ts';

/** The page that signs a person in for the request of a connected app. */
export const oauthSignInPage = '/oauth/sign-in';

/**
 * The page that asks for the terms, and then for the access of an app. It
 * shows a locked account that it is locked.
 */
export const oauthConsentPage = '/oauth/consent';

/**
 * Whether an account can give no app access now: it has no session, it is
 * locked, or it has not accepted the current legal documents. The database
 * refuses a code for an account that is not active, so this is asked first.
 */
export function oauthAccessHeld(
  identity: {
    sessionStanding(authUserId: string): Promise<SessionStanding | null>;
  },
  consent: ConsentAccess,
): (authUserId: string) => Promise<boolean> {
  return async (authUserId) => {
    const served = await identity.sessionStanding(authUserId);
    return (
      served === null ||
      served.standing === 'locked' ||
      accountNeedsConsent(consent, served.accountId)
    );
  };
}

/**
 * Sends the browser of a held account to the consent page, also when the
 * account approved the app before. A request with `prompt=none` gets
 * `interaction_required` at the address of the app instead.
 */
export function oauthPostLogin(held: (authUserId: string) => Promise<boolean>) {
  return {
    page: oauthConsentPage,
    // Consent is stored with no reference, as before.
    consentReferenceId: () => undefined,
    shouldRedirect: ({ user }: { readonly user: { readonly id: string } }) =>
      held(user.id),
  };
}

/**
 * The pages that a sign-in with a provider returns to, when it signs in for
 * the request of a connected app, or `null` for any other request.
 *
 * The provider plugin refuses a request with a wrong signature before the
 * sign-in starts, and it resumes a correct one after the sign-in. The caller
 * chooses no address here: a sign-in that fails returns to the sign-in page of
 * the same request, so the person can try again.
 */
export function oauthProviderReturn(
  path: string,
  body: unknown,
): {
  readonly callbackURL: string;
  readonly newUserCallbackURL: string;
  readonly errorCallbackURL: string;
} | null {
  if (path !== '/sign-in/social') return null;
  const query = readProperty(body, 'oauth_query');
  if (typeof query !== 'string' || query === '') return null;
  const page = `${oauthSignInPage}?${new URLSearchParams(query).toString()}`;
  return {
    callbackURL: page,
    newUserCallbackURL: page,
    errorCallbackURL: page,
  };
}

/**
 * Gives a sign-in with a provider the pages of `oauthProviderReturn`. It
 * stands after the OAuth provider, which checks the signature first.
 */
export const oauthProviderReturns = {
  id: 'tidynotebook-oauth-provider-returns',
  hooks: {
    before: [
      {
        matcher: (ctx) =>
          oauthProviderReturn(ctx.path ?? '', ctx.body) !== null,
        handler: createAuthMiddleware((ctx) =>
          Promise.resolve({
            context: { body: oauthProviderReturn(ctx.path, ctx.body) },
          }),
        ),
      },
    ],
  },
} satisfies BetterAuthPlugin;
