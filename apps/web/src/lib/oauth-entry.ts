import { productName } from '@tidynotebook/core';

export const oauthConsentRoute = '/oauth/consent';
export const oauthSignInRoute = '/oauth/sign-in';

export const oauthInvalidMessage =
  'This access request cannot open. Go back to the client and connect again.';

/** The form states its purpose before the person gives a password. */
export const oauthSignInDescription = `Sign in to connect an app to ${productName}. Then choose what it can do.`;
export const oauthResetSentence =
  'After you reset your password, go back to the app and start the connection again.';
export const oauthSignUpSentence =
  'After you finish your account, go back to the app and start the connection again.';

/** The address of the page that signs in for one signed request. */
export function oauthSignInAddress(query: string): string {
  return `${oauthSignInRoute}?${query}`;
}

/**
 * Separates the signed request from the failure that a sign-in with Google
 * added to it.
 *
 * The server signs every member of the request and writes `sig` last. The
 * callback adds the code of a failure after it, and the signature does not
 * match a query with these members. Only the two members of a failure come
 * off, so any other change of the request stays and the server refuses it.
 */
export function oauthSignInQuery(search: string): {
  readonly request: string;
  readonly failure: string;
} {
  const members = (search.startsWith('?') ? search.slice(1) : search).split(
    '&',
  );
  const signed = members.findLastIndex(
    (member) => !/^error(?:_description)?=/.test(member),
  );
  return members[signed]?.startsWith('sig=') === true
    ? {
        request: members.slice(0, signed + 1).join('&'),
        failure: members.slice(signed + 1).join('&'),
      }
    : { request: members.join('&'), failure: '' };
}
