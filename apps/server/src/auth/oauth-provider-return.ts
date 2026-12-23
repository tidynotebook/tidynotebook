/** The way back of a sign-in with a provider for a connected app. */
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthMiddleware } from 'better-auth/api';
import { readProperty } from '../values.ts';

/** The page that signs a person in for the request of a connected app. */
export const oauthSignInPage = '/oauth/sign-in';

/** The page that asks for the terms, and then for the access of an app. */
export const oauthConsentPage = '/oauth/consent';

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
