/**
 * The sign-in with Google, as the sign-in and the sign-up pages see it.
 *
 * The server sends the browser to Google and, after Google, back to the
 * sign-in page. When the sign-in fails, that address carries the code of the
 * failure in its `error` member, and the page shows the sentence of the code.
 */
import { productName } from '@tidynotebook/core';
import type { SignInWithProviderData } from '@tidynotebook/api-client';
import { queryValue } from './address-query.ts';
import { oauthInvalidMessage } from './oauth-entry.ts';
import { oauthSignInRoute } from './oauth-routes.ts';
import { signInRoute } from './sign-in-return.ts';
import { withSignUpRef } from './sign-up-ref.ts';

/** Where a sign-in with Google starts and what it goes back to. */
export type ProviderSignInStart = {
  /** The path of this origin that a successful sign-in opens. */
  readonly callbackURL: string;
  /** The channel tag of the page, or `null` for none. */
  readonly signUpRef: string | null;
  /**
   * The signed request of a connected app, or `undefined` for none. The server
   * then continues this request and ignores the paths of the page.
   */
  readonly oauthQuery?: string | undefined;
};

/** The body that starts a sign-in with Google, for both buttons. */
export function providerSignInBody({
  callbackURL,
  signUpRef,
  oauthQuery,
}: ProviderSignInStart): SignInWithProviderData['body'] {
  if (oauthQuery !== undefined)
    return {
      provider: 'google',
      callbackURL: oauthSignInRoute,
      errorCallbackURL: oauthSignInRoute,
      oauth_query: oauthQuery,
    };
  return {
    provider: 'google',
    callbackURL,
    errorCallbackURL: withSignUpRef(signInRoute, signUpRef),
    ...(signUpRef === null ? {} : { additionalData: { ref: signUpRef } }),
  };
}

/** The query member that names the failure. */
const errorParameter = 'error';

const sentences: Readonly<Record<string, string>> = {
  access_denied: 'The sign-in with Google stopped before it finished.',
  registration_closed:
    'This installation takes new accounts by invitation. Accept your invitation first, then sign in with Google.',
  signup_disabled:
    'This installation takes new accounts by invitation. Accept your invitation first, then sign in with Google.',
  email_not_verified:
    'Google did not confirm this email address. Confirm it with Google, or sign in with your password.',
  mailbox_taken: `Your inbox already has a ${productName} account with a different address, for example with other dots or a + tag. Sign in with that address and its password.`,
  account_not_linked:
    'An account with this email address exists, but Google cannot sign in to it yet. Sign in with your password. If you started a sign-up, open the link in its message first.',
  account_unavailable: 'This account cannot sign in.',
  ACCOUNT_UNAVAILABLE: 'This account cannot sign in.',
};

/** The sentence for any other failure, such as an expired attempt. */
const otherFailure = 'The sign-in with Google did not finish. Try again.';

/**
 * The sentence of the failure that the query of the sign-in address names,
 * or `null` when it names none.
 */
export function providerFailureOf(search: string): string | null {
  const code = queryValue(search, errorParameter);
  if (code === null) return null;
  return Object.hasOwn(sentences, code)
    ? (sentences[code] ?? null)
    : otherFailure;
}

/**
 * The failure code of the sign-in page that each refusal of the account
 * button matches. The account button gets a problem answer in place of an
 * address, so its codes are the problem codes of the server.
 */
const accountButtonCodes: Readonly<Record<string, string>> = {
  registration_closed: 'registration_closed',
  provider_address_unverified: 'email_not_verified',
  mailbox_taken: 'mailbox_taken',
  provider_account_not_linked: 'account_not_linked',
  account_unavailable: 'account_unavailable',
};

/**
 * The sentence of a refused sign-in with the Google account button, the
 * same one that the redirect flow shows for the same refusal.
 */
export function accountButtonFailureOf(problemCode: string | null): string {
  if (problemCode === 'oauth_request_invalid') return oauthInvalidMessage;
  const code =
    problemCode !== null && Object.hasOwn(accountButtonCodes, problemCode)
      ? accountButtonCodes[problemCode]
      : undefined;
  return (code === undefined ? undefined : sentences[code]) ?? otherFailure;
}
