/**
 * The rules of a sign-in with a provider, such as Google (`google.ts`), for
 * the database hooks of Better Auth: who may get a new account, and the one
 * registration path that makes it.
 */
import { randomUUID } from 'node:crypto';
import type {
  NewAccountSettings,
  RegistrationPolicy,
  RegistrationStore,
} from '@tidynotebook/core';
import {
  normalizeEmail,
  personalWorkspaceName,
  registerAccount,
} from '@tidynotebook/core';
import {
  registrationKey,
  type RegistrationIdentity,
  type Serialize,
} from './registration.ts';
import type { ProviderRefusal } from './google.ts';

/** What the rules of a Google sign-in read. */
export type ProviderSignInDependencies = {
  readonly identity: RegistrationIdentity &
    Pick<RegistrationStore, 'registrationPolicy'>;
  /**
   * The address of an account whose canonical form is the one of `email`,
   * other than `email` itself, or `null` for none.
   */
  readonly canonicalOwner: (email: string) => Promise<string | null>;
  /** The controls that a new account starts with (record 0189). */
  readonly newAccount: NewAccountSettings;
  /** The lock of one address. See `registrationKey`. */
  readonly serialize: Serialize;
  /**
   * Hears each account that a Google identity made, with the headers of the
   * callback request when the library gives them.
   */
  readonly onAccountMade?: (
    accountId: string,
    headers: Headers | undefined,
  ) => void;
};

/** A user of the provider, as the database hooks of Better Auth see it. */
export type ProviderUser = {
  readonly email: string;
  readonly emailVerified: boolean;
};

/** The rules that `better-auth.ts` calls for a sign-in with a provider. */
export type ProviderSignIn = {
  /**
   * Whether a new identity user of the provider may be written, or why not.
   * It runs before the library writes the user, so a refusal leaves nothing.
   */
  admit(user: ProviderUser): Promise<ProviderRefusal | null>;
  /**
   * Makes the account of an identity user that a provider made and that no
   * account links, and answers `null`, or why not.
   */
  register(
    authUserId: string,
    user: ProviderUser,
    headers?: Headers,
  ): Promise<ProviderRefusal | null>;
  /**
   * The address of the account that holds the mailbox of `user` under
   * another address, or `null`. It answers only for an address that the
   * provider verified: the person then owns the mailbox, so the address of
   * the other account is no secret from them.
   */
  mailboxOwner(user: ProviderUser): Promise<string | null>;
};

/** Whether the policy, the proof and the mailbox allow a new account. */
async function admission(
  dependencies: ProviderSignInDependencies,
  user: ProviderUser,
  policy: RegistrationPolicy,
): Promise<ProviderRefusal | null> {
  if (!user.emailVerified) return 'email_not_verified';
  if (policy !== 'open') return 'registration_closed';
  const email = normalizeEmail(user.email);
  if (email === null) return 'email_not_verified';
  if ((await dependencies.canonicalOwner(email)) !== null)
    return 'mailbox_taken';
  return null;
}

/** Builds the rules of a sign-in with a provider. */
export function providerSignIn(
  dependencies: ProviderSignInDependencies,
): ProviderSignIn {
  return {
    admit: async (user) =>
      admission(
        dependencies,
        user,
        await dependencies.identity.registrationPolicy(),
      ),
    register: async (authUserId, user, headers) => {
      const email = normalizeEmail(user.email) ?? user.email;
      return dependencies.serialize(registrationKey(email), async () => {
        // An account that exists and gives no session is disabled or
        // removed. A provider never makes a second one.
        if ((await dependencies.identity.accountOf(authUserId)) !== null)
          return 'account_unavailable';
        const refused = await admission(
          dependencies,
          user,
          await dependencies.identity.registrationPolicy(),
        );
        if (refused !== null) return refused;
        const made = await registerAccount(dependencies.identity, {
          authUserId,
          ground: { kind: 'open' },
          accountId: randomUUID(),
          workspaceId: randomUUID(),
          workspaceName: personalWorkspaceName,
          newAccount: dependencies.newAccount,
        });
        if (!made.ok)
          return made.error.code === 'registration_closed'
            ? 'registration_closed'
            : 'account_unavailable';
        dependencies.onAccountMade?.(made.value, headers);
        return null;
      });
    },
    mailboxOwner: async (user) => {
      if (!user.emailVerified) return null;
      const email = normalizeEmail(user.email);
      return email === null ? null : dependencies.canonicalOwner(email);
    },
  };
}
