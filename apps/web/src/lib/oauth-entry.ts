import { productName } from '@tidynotebook/core';

export const oauthConsentRoute = '/oauth/consent';
export const oauthSignInRoute = '/oauth/sign-in';

export const oauthInvalidMessage =
  'This access request cannot open. Go back to the client and connect again.';

/** The form states its purpose before the person gives a password. */
export const oauthSignInDescription = `Sign in to connect an app to ${productName}. Then choose what it can do.`;
export const oauthResetSentence =
  'After you reset your password, go back to the app and start the connection again.';
