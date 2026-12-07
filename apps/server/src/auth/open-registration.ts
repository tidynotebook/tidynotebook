/**
 * Open registration: a sign-up and the proof of its address (record 0114).
 *
 * A sign-up makes a pending identity user with an unverified address and sends
 * a verification link. No account and no session exist before the person
 * opens the link. The link makes the account through the one registration
 * path, with the `open` ground. The signup browser can then continue once with
 * its separate short-lived proof (0239), or the person signs in. A pending
 * identity user that nobody verifies expires, and the hourly run removes it.
 *
 * **The browser that signed up continues.** The link makes the account with
 * the password of the sign-up in the browser that signed up. In any other
 * browser the person sets the password at the link, and the browser of the
 * sign-up then signs in with that password. Verifications and sign-ups of one
 * identity run one at a time, on every server.
 *
 * **One answer for every address.** A new address, a pending address and an
 * address that already signs in all end in the same success, so a stranger
 * learns nothing about an address. A pending address is replaced with its
 * password, so a person who signed up first with the address of another
 * person keeps nothing. An address that already signs in gets a message to its
 * owner. Each branch hashes one password and sends one message, so the time of
 * the answer does not show the branch. A leaked password is refused before the
 * address is read, so that refusal is the same for every address as well.
 *
 * **One proof of work for each sign-up.** A sign-up carries the solution of
 * one challenge of this server (record 0115). The proof is checked before the
 * address is read, and a challenge counts once.
 *
 * **Consent to the legal documents.** When the installation names its terms
 * and its privacy notice, a sign-up names the versions that the person
 * accepted (record 0120). The link carries them, and the account stores them
 * when the link makes it.
 *
 * **One message budget for each address.** The transport of this module is
 * the budgeted transport of `mail.ts`, so a message counts against a limit of
 * the target address and a sign-up cannot flood the mailbox of another
 * person. Over the limit the sign-up still answers the same and sends nothing
 * (record 0141).
 */
import { createHash, randomUUID } from 'node:crypto';
import type {
  ConsentVersions,
  LegalDocuments,
  NewAccountSettings,
  RegistrationPolicy,
  RegistrationStore,
  Result,
  WorkspaceAdminStore,
} from '@notesapp/core';
import {
  consentMatches,
  fail,
  verifyActor,
  normalizeEmail,
  ok,
  openSignUpAction,
  passwordProblem,
  personalWorkspaceName,
  registerAccount,
} from '@notesapp/core';
import {
  authStorageFailure,
  rethrowAuthError,
  type NotesappAuth,
} from './better-auth.ts';
import type { Mailer, MailMessage } from './mail.ts';
import { signUpAttemptMessage, verificationMessage } from './messages.ts';
import type { RegistrationIdentity } from './registration.ts';
import type { VerificationTokens } from './verification.ts';
import type { ProofAttempt, SignUpChallenges } from './proof-of-work.ts';
import { readProperty } from '../values.ts';

/** What open registration needs from the composition. */
export type OpenRegistrationDependencies = {
  readonly auth: NotesappAuth;
  readonly identity: RegistrationIdentity &
    Pick<RegistrationStore, 'registrationPolicy'>;
  /** The account store, which keeps the consent of a new account. */
  readonly accounts: WorkspaceAdminStore;
  /**
   * The legal documents that apply now, or `null` (records 0120, 0148). The
   * decider of `installation-settings.ts` answers at each sign-up.
   */
  readonly documents: () => Promise<LegalDocuments | null>;
  /**
   * The mailer. The open policy needs a transport (record 0114). The
   * composition gives the budgeted mailer of `mail.ts`, so a sign-up cannot
   * flood the mailbox of another person (record 0141).
   */
  readonly mail: Mailer;
  /** The application origin, which every link of a message names. */
  readonly origin: string;
  /** How long a pending sign-up waits for its verification. */
  readonly pendingHours: number;
  readonly tokens: VerificationTokens;
  /** Whether the breach service lists a new password (record 0116). */
  readonly breached: (password: string) => Promise<boolean>;
  /** The challenges of the proof of work (record 0115). */
  readonly challenges: SignUpChallenges;
  /** Marks one challenge used, and answers whether this was the first use. */
  readonly useChallenge: (digest: string, expiresAt: Date) => Promise<boolean>;
  /** The controls that a new account starts with (record 0189). */
  readonly newAccount: NewAccountSettings;
  /**
   * Runs one step alone for its key on every server of the installation. The
   * composition gives the advisory lock of the coordination store.
   */
  readonly serialize: <T>(key: string, run: () => Promise<T>) => Promise<T>;
  /** Removes the browser proof of a pending identity user. */
  readonly revokeContinuation: (authUserId: string) => Promise<void>;
  readonly clock: () => Date;
};

/** The lock key of one identity user. It names no address. */
function identityKey(authUserId: string): string {
  return `registration:${createHash('sha256').update(authUserId).digest('hex')}`;
}

/** What a person gives to sign up. */
export type SignUpInput = {
  readonly email: string;
  readonly password: string;
  readonly name: string | null;
  readonly proof: ProofAttempt;
  /** The versions of the legal documents that the person accepted. */
  readonly consent: ConsentVersions | null;
};

/** The address of the page that opens a verification link. */
export function verificationLink(origin: string, token: string): string {
  return `${origin}/verify#${token}`;
}

/** Sends one message, when the installation has a transport. */
async function send(
  dependencies: OpenRegistrationDependencies,
  message: MailMessage,
): Promise<void> {
  const transport = await dependencies.mail.current();
  if (transport === null) return;
  await transport.send(message);
}

/**
 * Takes one sign-up. The answer is the same success for every address, and
 * a refusal only for a closed policy or a leaked password. The internal result
 * names a newly pending identity for browser continuation, never a known one.
 */
export async function signUpOpen(
  dependencies: OpenRegistrationDependencies,
  input: SignUpInput,
): Promise<Result<string | null>> {
  if (!(await openRegistration(dependencies.identity, dependencies.mail)))
    return fail('registration_closed');
  const refusal = await dependencies.challenges.check(
    input.proof,
    dependencies.clock(),
    dependencies.useChallenge,
  );
  if (refusal !== null) return fail('proof_invalid');
  const documents = await dependencies.documents();
  if (documents !== null && !consentMatches(documents, input.consent))
    return fail('consent_required');
  if (await dependencies.breached(input.password))
    return fail('password_breached');
  const email = normalizeEmail(input.email);
  if (email === null) return ok(null);
  const { auth, identity } = dependencies;
  const context = await auth.$context;
  const existing = await context.internalAdapter
    .findUserByEmail(email)
    .catch(rethrowAuthError);
  const linked =
    existing === null
      ? null
      : { linked: (await identity.accountOf(existing.user.id)) !== null };
  let action = openSignUpAction(linked);
  // Each branch takes the lock of an identity and reads its account, so the
  // time does not show a pending address. A verification that linked the
  // identity since the first read wins, and the address gets the message.
  action = await dependencies.serialize(
    identityKey(existing?.user.id ?? randomUUID()),
    async () => {
      const relinked = await identity.accountOf(
        existing?.user.id ?? randomUUID(),
      );
      if (action !== 'replace' || existing === null) return action;
      if (relinked !== null) return 'notify';
      await context.internalAdapter
        .deleteUser(existing.user.id)
        .catch(rethrowAuthError);
      return action;
    },
  );
  if (action === 'notify') {
    // The same work as a new sign-up: one hash of the password, one message.
    await context.password.hash(input.password);
    await send(
      dependencies,
      signUpAttemptMessage({
        to: email,
        origin: dependencies.origin,
        supportUrl: dependencies.mail.supportUrl ?? null,
      }),
    );
    return ok(null);
  }
  let authUserId: string;
  try {
    const created: unknown = await auth.api.signUpEmail({
      body: { email, name: input.name ?? email, password: input.password },
    });
    const id = readProperty(readProperty(created, 'user'), 'id');
    if (typeof id !== 'string' || id === '') return ok(null);
    authUserId = id;
  } catch (error) {
    const storage = authStorageFailure(error);
    if (storage !== undefined) throw storage;
    // Two sign-ups for one address race here, and the other one holds the
    // address now. That one sent its own message.
    return ok(null);
  }
  const expiresAt = new Date(
    dependencies.clock().getTime() + dependencies.pendingHours * 3_600_000,
  );
  const token = dependencies.tokens.issue(
    authUserId,
    expiresAt,
    documents === null ? null : input.consent,
  );
  await send(
    dependencies,
    verificationMessage({
      supportUrl: dependencies.mail.supportUrl ?? null,
      to: email,
      origin: dependencies.origin,
      link: verificationLink(dependencies.origin, token),
      lifetimeHours: dependencies.pendingHours,
    }),
  );
  return ok(authUserId);
}

/** What the verification request brings besides the token. */
export type VerificationAccess = {
  /** Whether this browser started the sign-up of the pending identity. */
  readonly sameBrowser: (authUserId: string) => Promise<boolean>;
  /** A new password, which another browser must give. */
  readonly password: string | null;
};

/** What a verification made. */
export type Verified = {
  readonly authUserId: string;
  readonly accountId: string;
  readonly email: string;
  /** Whether this use made the account, so its first note goes in once. */
  readonly created: boolean;
  /**
   * Whether this use made the account in the browser of the sign-up, which
   * alone continues into a session.
   */
  readonly continues: boolean;
};

/**
 * Proves the address of one pending sign-up and makes its account.
 *
 * An expired, a forged and a replaced token all answer one refusal. A second
 * use of a valid token answers the account that the first use made. In
 * another browser than the sign-up, the first use sets the password.
 */
export async function verifyOpen(
  dependencies: OpenRegistrationDependencies,
  token: string,
  access: VerificationAccess,
): Promise<Result<Verified>> {
  const claim = dependencies.tokens.read(token, dependencies.clock());
  if (claim === null) return fail('verification_invalid');
  const authUserId = claim.authUserId;
  const context = await dependencies.auth.$context;
  const found = await context.internalAdapter
    .findUserById(authUserId)
    .catch(rethrowAuthError);
  if (found === null) return fail('verification_invalid');
  const existing = async (
    accountId: string,
    email: string,
    emailVerified: boolean,
  ): Promise<Result<Verified>> => {
    if (!emailVerified)
      await context.internalAdapter
        .updateUser(authUserId, { emailVerified: true })
        .catch(rethrowAuthError);
    return ok({
      authUserId,
      accountId,
      email,
      created: false,
      continues: false,
    });
  };
  const linked = await dependencies.identity.accountOf(authUserId);
  if (linked !== null)
    return existing(linked, found.email, found.emailVerified);
  const sameBrowser = await access.sameBrowser(authUserId);
  let hash: string | null = null;
  if (!sameBrowser) {
    // A password that sign-in would refuse counts as no password.
    if (access.password === null || passwordProblem(access.password) !== null)
      return fail('verification_password_required');
    if (await dependencies.breached(access.password))
      return fail('password_breached');
    hash = await context.password.hash(access.password);
  }
  return dependencies.serialize(identityKey(authUserId), async () => {
    // Read again under the lock: another verification can have made the
    // account, and a sign-up can have replaced the identity user.
    const user = await context.internalAdapter
      .findUserById(authUserId)
      .catch(rethrowAuthError);
    if (user === null) return fail('verification_invalid');
    const before = await dependencies.identity.accountOf(authUserId);
    if (before !== null)
      return existing(before, user.email, user.emailVerified);
    if (hash !== null) {
      await context.internalAdapter
        .updatePassword(authUserId, hash)
        .catch(rethrowAuthError);
      await dependencies.revokeContinuation(authUserId);
    }
    const made = await registerAccount(dependencies.identity, {
      authUserId,
      ground: { kind: 'open' },
      accountId: randomUUID(),
      workspaceId: randomUUID(),
      workspaceName: personalWorkspaceName,
      newAccount: dependencies.newAccount,
    });
    if (!made.ok) return fail(made.error.code);
    // The account keeps the versions that the person accepted at the sign-up.
    // A version raised since then asks again at the first sign-in.
    const consent = claim.consent;
    const actor = verifyActor(made.value, []);
    if (consent !== null && actor.ok)
      await dependencies.accounts.account(actor.value, (tx) =>
        tx.recordConsent(consent),
      );
    // The account exists, so the address counts as proved from now on and the
    // person can sign in.
    await context.internalAdapter
      .updateUser(authUserId, { emailVerified: true })
      .catch(rethrowAuthError);
    return ok({
      authUserId,
      accountId: made.value,
      email: user.email,
      created: true,
      continues: hash === null,
    });
  });
}

/**
 * Whether the installation takes a sign-up now: the policy is open and a
 * message can go. A sign-up proves its address by a link in a message, so
 * with no transport, for example a stored one that a changed server secret
 * cannot open, a sign-up would make a pending account that nobody can finish
 * (record 0148).
 */
export async function openRegistration(
  identity: { registrationPolicy(): Promise<RegistrationPolicy> },
  mail: Pick<Mailer, 'available'>,
): Promise<boolean> {
  return (
    (await identity.registrationPolicy()) === 'open' && (await mail.available())
  );
}
