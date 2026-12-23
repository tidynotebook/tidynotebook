import { getOAuthState } from 'better-auth/api';
import { readSignUpRef } from '@tidynotebook/core';
import { readProperty } from '../values.ts';

/** What the library gives a database hook that runs before a new session. */
export type SessionContext = {
  path?: string;
  body?: unknown;
  request?: Request | undefined;
  context?: {
    internalAdapter: {
      findUserById(
        id: string,
      ): Promise<{ email: string; emailVerified: boolean } | null>;
    };
  };
};

/** What the request of a sign-in with a provider says about a sign-up. */
export type SignUpOrigin = {
  /** The headers of the request, when the library gives them. */
  readonly headers: Headers | undefined;
  /** The channel tag of the link that brought the person, or `null`. */
  readonly ref: string | null;
};

/**
 * Reads the origin in a database hook of Better Auth. The page sends the
 * channel tag in the `additionalData` of the sign-in. The ID token flow makes
 * the account in that same request. The redirect flow makes it in the
 * callback, and the library keeps the data on the server until then, in the
 * state of the flow. A browser wrote the data, so only a real tag counts.
 */
export async function signUpOriginOf(
  context: Pick<SessionContext, 'body' | 'request'> | null,
): Promise<SignUpOrigin> {
  const sent = readProperty(context?.body, 'additionalData');
  return {
    headers: context?.request?.headers,
    ref:
      readSignUpRef(readProperty(sent, 'ref')) ??
      readSignUpRef(readProperty(await getOAuthState(), 'ref')),
  };
}
