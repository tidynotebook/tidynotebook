/**
 * The optional sign-in with Google.
 *
 * It is off unless the installation names the client ID and the client secret
 * of a Google OAuth client. With both, the sign-in and the sign-up pages show
 * **Continue with Google**, and the server mounts the sign-in route and the
 * callback route of the Google provider of Better Auth.
 *
 * Google proves the address of a person when it reports it as verified. So:
 *
 * - A Google identity joins the account of the same address only when Google
 *   reports the address as verified. Better Auth refuses the other cases
 *   with `account_not_linked`.
 * - A new account comes from a Google identity only when Google reports the
 *   address as verified, the installation takes open sign-ups, and no account
 *   uses another spelling of the same mailbox. A new account goes through the
 *   one registration path, with the `open` ground. An invitation installation
 *   makes no account for a new Google identity.
 * - A pending sign-up of the address has no proved owner, so Better Auth
 *   never joins a Google identity to it (`account_not_linked`). The person
 *   finishes the sign-up from its link, or the pending sign-up expires.
 * - A locked account stays locked, and a disabled one gets no session.
 *
 * This module holds the configuration and the codes of a refusal. The rules
 * are in `provider-sign-in.ts`, and `better-auth.ts` calls them from the
 * database hooks of the library.
 */
import { productName } from '@tidynotebook/core';

export const googleVariables = [
  'TIDYNOTEBOOK_GOOGLE_CLIENT_ID',
  'TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET',
] as const;

export type GoogleEnvironment = Partial<
  Record<(typeof googleVariables)[number], string>
>;

/** The JSON Schema members of the variables, for the config schema. */
export const googleSchemaProperties = {
  TIDYNOTEBOOK_GOOGLE_CLIENT_ID: { type: 'string', maxLength: 256 },
  // A secret is checked where it is read, so no message of the schema
  // describes it.
  TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET: { type: 'string' },
} as const;

/** The Google OAuth client of the installation. */
export type GoogleConfig = {
  readonly clientId: string;
  readonly clientSecret: string;
};

export type GoogleRead =
  | { readonly ok: true; readonly config: GoogleConfig | null }
  | { readonly ok: false; readonly issues: readonly string[] };

/** The ID of the provider in Better Auth and in its callback path. */
export const googleProviderId = 'google';

/** The address of the callback that the Google client must allow. */
export function googleRedirectUri(origin: string): string {
  return `${origin}/api/auth/callback/${googleProviderId}`;
}

const clientIdPattern = /^[\x21-\x7e]{1,256}\.apps\.googleusercontent\.com$/;
const secretPattern = /^[\x21-\x7e]{1,256}$/;

/**
 * Reads the Google variables. Neither set is off. One without the other is a
 * mistake that stops the server. `secretSource` names the variable that the
 * operator set for the secret, its `_FILE` variable or itself. A message never
 * holds a value.
 */
export function readGoogleConfig(
  raw: GoogleEnvironment,
  secretSource: string,
): GoogleRead {
  const clientId = raw.TIDYNOTEBOOK_GOOGLE_CLIENT_ID;
  const clientSecret = raw.TIDYNOTEBOOK_GOOGLE_CLIENT_SECRET;
  const idSet = clientId !== undefined && clientId !== '';
  const secretSet = clientSecret !== undefined && clientSecret !== '';
  if (!idSet && !secretSet) return { ok: true, config: null };
  const issues: string[] = [];
  if (!idSet || !clientIdPattern.test(clientId))
    issues.push(
      'TIDYNOTEBOOK_GOOGLE_CLIENT_ID: the sign-in with Google needs the client ID of a Google OAuth client, which ends with .apps.googleusercontent.com. Copy it from the Clients page of Google Auth Platform, or remove the Google settings.',
    );
  if (!secretSet || !secretPattern.test(clientSecret))
    issues.push(
      `${secretSource}: the sign-in with Google needs the client secret of the same Google OAuth client, as printable characters with no spaces. Copy it from the Clients page of Google Auth Platform, or remove the Google settings.`,
    );
  if (issues.length > 0 || clientId === undefined || clientSecret === undefined)
    return { ok: false, issues };
  return { ok: true, config: { clientId, clientSecret } };
}

/**
 * Why a Google identity gets no account and no session. Each code reaches
 * the sign-in page as the `error` of the address, so the page explains it.
 */
export type ProviderRefusal =
  | 'registration_closed'
  | 'email_not_verified'
  | 'mailbox_taken'
  | 'account_unavailable';

/** The human sentence of a refusal, which Better Auth also carries. */
export const providerRefusalMessages: Readonly<
  Record<ProviderRefusal, string>
> = {
  registration_closed:
    'This installation takes new accounts by invitation. Accept your invitation first, then sign in with Google.',
  email_not_verified:
    'Google did not confirm this email address, so it cannot make an account.',
  mailbox_taken: `Your inbox already has a ${productName} account with a different address. Sign in with that address.`,
  account_unavailable: 'This account cannot sign in.',
};
