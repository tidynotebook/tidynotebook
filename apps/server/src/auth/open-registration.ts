/**
 * Open registration: a sign-up and the proof of its address.
 *
 * A sign-up takes an address only. It makes a pending identity user with an
 * unverified address and no password, and sends a verification link. No
 * account, no password and no session exist before the person opens the
 * link. A pending identity user that nobody verifies expires, and the hourly
 * run removes it.
 *
 * **The password comes after the proof.** At the link, the person chooses the
 * password and accepts the legal documents. Only then does the link make the
 * account through the one registration path, with the `open` ground, and
 * start its session. Nobody can choose the password of an address whose mail
 * they cannot read, so a stranger who signs up with the address of another
 * person can never sign in to the account that the owner of the address
 * finishes (account pre-hijacking). Verifications, sign-ups and registrations
 * of one address run one at a time, on every server.
 *
 * **One answer for every address.** A new address, a pending address and an
 * address that already signs in all end in the same success, so a stranger
 * learns nothing about an address. A pending address is replaced, so every
 * link of the earlier sign-up opens nothing. An address that already signs in
 * gets a message to its owner. Each branch sends one message after the
 * answer, so neither the status nor the time of the answer depends on the
 * mail server.
 *
 * **One account for each mailbox.** Some providers deliver many spellings of
 * one address to one mailbox (`canonicalEmail` of `@tidynotebook/core`). A
 * sign-up for a new address whose canonical form is the one of an address
 * that an account signs in with makes no account. It ends in the same
 * success, and the message goes to the address of the account, which is the
 * same mailbox. Existing accounts keep their addresses, and a pending sign-up
 * of another spelling does not count, so nobody can hold a mailbox with a
 * sign-up that they never finish. The lock is the lock of the written
 * address, so two spellings that sign up at the same moment can both pass.
 *
 * **One proof of work for each sign-up.** A sign-up carries the solution of
 * one challenge of this server. The proof is checked before the address is
 * read, and a challenge counts once.
 *
 * **An optional Turnstile check.** When the installation turns it on, a
 * sign-up carries a token of the Cloudflare Turnstile widget, and the server
 * checks it before the proof of work and before the address is read. The
 * refusal is the same for every address.
 *
 * **Consent to the legal documents.** When the installation names its terms
 * and its privacy notice, the person accepts them where they choose the
 * password. The account then stores the consent of the owner of the address,
 * and never the consent of a stranger who signed up with it.
 *
 * **One message budget for each address.** The transport of this module is
 * the budgeted transport of `mail.ts`, so a message counts against a limit of
 * the target address and a sign-up cannot flood the mailbox of another
 * person. Over the limit the sign-up still answers the same and sends nothing.
 *
 * **A daily budget of sign-up messages.** A hosted installation can send
 * only so many messages in a day. Each accepted sign-up takes one message of
 * that budget before the address is read, so the budget is the same for
 * every address. When the budget is used, the sign-up is refused with
 * `sign_ups_paused` and makes no identity user, because its verification
 * message could not leave.
 */
import { randomUUID } from 'node:crypto';
import type { EventEmitter } from 'node:events';
import { runWithTransaction } from '@better-auth/core/context';
import type {
  ConsentVersions,
  LegalDocuments,
  NewAccountSettings,
  RegistrationPolicy,
  RegistrationStore,
  Result,
} from '@tidynotebook/core';
import {
  consentMatches,
  fail,
  normalizeEmail,
  ok,
  openSignUpAction,
  passwordProblem,
  personalWorkspaceName,
  registerAccount,
} from '@tidynotebook/core';
import { type TidyNotebookAuth } from './better-auth.ts';
import { rethrowAuthError } from './storage-failure.ts';
import type { MailMessage } from '@tidynotebook/mail';
import type { Mailer } from './mail.ts';
import { signUpAttemptMessage, verificationMessage } from './messages.ts';
import {
  registrationKey,
  type RegistrationIdentity,
  type Serialize,
} from './registration.ts';
import type { VerificationTokens } from './verification.ts';
import type { ProofAttempt, SignUpChallenges } from './proof-of-work.ts';

/**
 * The address check of the sign-in of the library (the `z.email()` pattern of
 * zod 4.5). The contract accepts a wider form, such as a host with no dot, and
 * an account made with such an address could never sign in.
 */
const signInAddress =
  /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

/** The stored form of a sign-up address, or `null` when no account can use it. */
function signUpEmail(value: string): string | null {
  const email = normalizeEmail(value);
  return email !== null && signInAddress.test(email) ? email : null;
}

/** An identity user of the protocol library, as open registration reads it. */
export type IdentityUser = {
  readonly id: string;
  readonly email: string;
  readonly emailVerified: boolean;
};

/** The identity users that open registration reads and writes. */
export type IdentityUsers = {
  byId(authUserId: string): Promise<IdentityUser | null>;
  byEmail(email: string): Promise<IdentityUser | null>;
  /**
   * Makes a pending user with an unverified address and no password, and
   * removes `replaced` in the same write. Answers the new user.
   */
  createPending(
    email: string,
    name: string,
    replaced: string | null,
  ): Promise<string>;
  /** Sets the password hash of a user, with or without a password before. */
  setPassword(authUserId: string, hash: string): Promise<void>;
  markVerified(authUserId: string): Promise<void>;
  hash(password: string): Promise<string>;
};

/** The identity users of the Better Auth instance of this server. */
export function identityUsers(auth: TidyNotebookAuth): IdentityUsers {
  const context = auth.$context;
  const userOf = (
    user: { id: string; email: string; emailVerified: boolean } | null,
  ): IdentityUser | null =>
    user === null
      ? null
      : { id: user.id, email: user.email, emailVerified: user.emailVerified };
  return {
    byId: async (authUserId) =>
      userOf(
        await (
          await context
        ).internalAdapter
          .findUserById(authUserId)
          .catch(rethrowAuthError),
      ),
    byEmail: async (email) =>
      userOf(
        (
          await (
            await context
          ).internalAdapter
            .findUserByEmail(email)
            .catch(rethrowAuthError)
        )?.user ?? null,
      ),
    createPending: async (email, name, replaced) => {
      const { adapter, internalAdapter } = await context;
      // The removal of a replaced pending user and the new user are one
      // write. No failure leaves the address with no pending user, and a
      // failure keeps the link of the replaced user.
      const user = await runWithTransaction(adapter, async () => {
        if (replaced !== null) await internalAdapter.deleteUser(replaced);
        return internalAdapter.createUser(
          { email, name, emailVerified: false },
          { method: 'email-password' },
        );
      }).catch(rethrowAuthError);
      return user.id;
    },
    setPassword: async (authUserId, hash) => {
      const { internalAdapter } = await context;
      // A pending user of an earlier version has the password of its
      // sign-up. A new one has no credential yet.
      const credential = await internalAdapter
        .findCredentialAccount(authUserId)
        .catch(rethrowAuthError);
      if (credential === null)
        await internalAdapter
          .linkAccount({
            userId: authUserId,
            providerId: 'credential',
            accountId: authUserId,
            password: hash,
          })
          .catch(rethrowAuthError);
      else
        await internalAdapter
          .updatePassword(authUserId, hash)
          .catch(rethrowAuthError);
    },
    markVerified: async (authUserId) => {
      await (
        await context
      ).internalAdapter
        .updateUser(authUserId, { emailVerified: true })
        .catch(rethrowAuthError);
    },
    hash: async (password) => (await context).password.hash(password),
  };
}

/** What open registration needs from the composition. */
export type OpenRegistrationDependencies = {
  readonly users: IdentityUsers;
  readonly identity: RegistrationIdentity &
    Pick<RegistrationStore, 'registrationPolicy'>;
  /** Keeps the consent of a new account. */
  readonly recordConsent: (
    accountId: string,
    consent: ConsentVersions,
  ) => Promise<void>;
  /**
   * The legal documents that apply now, or `null`. The decider of
   * `installation-settings.ts` answers at each sign-up.
   */
  readonly documents: () => Promise<LegalDocuments | null>;
  /**
   * The mailer. The open policy needs a transport. The composition gives the
   * budgeted mailer of `mail.ts`, so a sign-up cannot flood the mailbox of
   * another person.
   */
  readonly mail: Mailer;
  /** The application origin, which every link of a message names. */
  readonly origin: string;
  /** How long a pending sign-up waits for its verification. */
  readonly pendingHours: number;
  readonly tokens: VerificationTokens;
  /** Whether the breach service lists a new password. */
  readonly breached: (password: string) => Promise<boolean>;
  /**
   * The address of an account whose canonical form is the one of `email`,
   * other than `email` itself, or `null` for none.
   */
  readonly canonicalOwner: (email: string) => Promise<string | null>;
  readonly challenges: SignUpChallenges;
  /**
   * Whether a Turnstile token passes, for the client address of the
   * sign-up, or `null` when the installation has no Turnstile check.
   */
  readonly humanCheck:
    ((token: string | null, clientAddress: string) => Promise<boolean>) | null;
  /**
   * Takes one message of the daily sign-up budget, and answers `false` when
   * the budget is used, or `null` when the installation has no such budget.
   */
  readonly signUpBudget: (() => Promise<boolean>) | null;
  /** Marks one challenge used, and answers whether this was the first use. */
  readonly useChallenge: (digest: string, expiresAt: Date) => Promise<boolean>;
  readonly newAccount: NewAccountSettings;
  /** The lock of one address. See `registrationKey`. */
  readonly serialize: Serialize;
  readonly clock: () => Date;
};

/** What a person gives to sign up. */
export type SignUpInput = {
  readonly email: string;
  readonly name: string | null;
  readonly proof: ProofAttempt;
  /** The token of the Turnstile widget, or `null` when the form sent none. */
  readonly turnstileToken: string | null;
  /** The client address that this server resolved for the request. */
  readonly clientAddress: string;
  /** The channel tag of the link that brought the person, or `null`. */
  readonly ref: string | null;
};

/**
 * The address of the page that opens a verification link. The page cannot
 * read the token, so the address repeats the channel tag for a person who
 * asks for a new link. The new account counts for the tag of the token.
 */
export function verificationLink(
  origin: string,
  token: string,
  ref: string | null,
): string {
  return `${origin}/verify${ref === null ? '' : `?ref=${ref}`}#${token}`;
}

/**
 * Takes one sign-up. The answer is the same success for every address, and
 * a refusal only for a closed policy, a Turnstile token that fails, a used
 * proof of work or a used daily message budget.
 *
 * The success holds the one message of the sign-up, or `null`. The caller
 * sends it after the answer, so neither the status nor the time of the
 * answer depends on the mail server.
 */
export async function signUpOpen(
  dependencies: OpenRegistrationDependencies,
  input: SignUpInput,
): Promise<Result<MailMessage | null>> {
  if (!(await openRegistration(dependencies.identity, dependencies.mail)))
    return fail('registration_closed');
  if (
    dependencies.humanCheck !== null &&
    !(await dependencies.humanCheck(input.turnstileToken, input.clientAddress))
  )
    return fail('human_check_failed');
  const refusal = await dependencies.challenges.check(
    input.proof,
    dependencies.clock(),
    dependencies.useChallenge,
  );
  if (refusal !== null) return fail('proof_invalid');
  // After every refusal that a script can cause, so a refused sign-up never
  // takes a message of the budget.
  if (
    dependencies.signUpBudget !== null &&
    !(await dependencies.signUpBudget())
  )
    return fail('sign_ups_paused');
  const { users, identity } = dependencies;
  const email = signUpEmail(input.email);
  if (email === null) return ok(null);
  // The lookup, the replacement and the new identity user run under the lock
  // of the address. A verification of a pending identity user waits, so it
  // cannot link one that this sign-up replaces.
  const outcome = await dependencies.serialize(
    registrationKey(email),
    async (): Promise<
      | { readonly kind: 'notify'; readonly to: string }
      | { readonly kind: 'made'; id: string }
    > => {
      const existing = await users.byEmail(email);
      const action = openSignUpAction(
        existing === null
          ? null
          : { linked: (await identity.accountOf(existing.id)) !== null },
      );
      const owner =
        action === 'notify' ? email : await dependencies.canonicalOwner(email);
      if (owner !== null) return { kind: 'notify', to: owner };
      const made = await users.createPending(
        email,
        input.name ?? email,
        action === 'replace' && existing !== null ? existing.id : null,
      );
      return { kind: 'made', id: made };
    },
  );
  if (outcome.kind === 'notify')
    return ok(
      signUpAttemptMessage({
        to: outcome.to,
        origin: dependencies.origin,
        supportUrl: dependencies.mail.supportUrl ?? null,
      }),
    );
  const authUserId = outcome.id;
  const expiresAt = new Date(
    dependencies.clock().getTime() + dependencies.pendingHours * 3_600_000,
  );
  const token = dependencies.tokens.issue(authUserId, expiresAt, input.ref);
  return ok(
    verificationMessage({
      supportUrl: dependencies.mail.supportUrl ?? null,
      to: email,
      origin: dependencies.origin,
      link: verificationLink(dependencies.origin, token, input.ref),
      lifetimeHours: dependencies.pendingHours,
    }),
  );
}

/** The response of a request, which says when it is sent or closed. */
export type SentResponse = Pick<EventEmitter, 'once'> & {
  readonly writableFinished: boolean;
  readonly destroyed: boolean;
};

/**
 * Sends the message of a sign-up once its answer is sent, or once the
 * connection closes. Both can happen before this call, while the sign-up
 * runs, and then the message starts at once. A failure reaches only `failed`, because the person who
 * signed up already has the common answer.
 */
export function sendAfterAnswer(
  response: SentResponse,
  mail: Mailer,
  message: MailMessage,
  failed: (error: unknown) => void,
): void {
  let started = false;
  const start = (): void => {
    if (started) return;
    started = true;
    void (async () => {
      const transport = await mail.current();
      await transport?.send(message);
    })().catch(failed);
  };
  if (response.writableFinished || response.destroyed) {
    start();
    return;
  }
  response.once('finish', start);
  response.once('close', start);
}

/** What the person gives at the link besides the token. */
export type VerificationInput = {
  /** The password of the new account, or `null` when the request has none. */
  readonly password: string | null;
  /** The versions of the legal documents that the person accepted. */
  readonly consent: ConsentVersions | null;
};

/** What a verification made. */
export type Verified = {
  readonly authUserId: string;
  readonly accountId: string;
  readonly email: string;
  /**
   * Whether this use made the account, so its first note goes in once and
   * its session starts with the password of this use.
   */
  readonly created: boolean;
  /** The channel tag of the sign-up, or `null` for none. */
  readonly ref: string | null;
};

/** What a valid link names before the person uses it. */
export type VerificationState = {
  readonly email: string;
  /** Whether the account of the link exists already. */
  readonly verified: boolean;
};

/**
 * Reads the address of a link and whether its account exists, so the page of
 * the link shows the address before the person chooses the password. It
 * changes nothing.
 */
export async function readVerification(
  dependencies: Pick<
    OpenRegistrationDependencies,
    'users' | 'identity' | 'tokens' | 'clock'
  >,
  token: string,
): Promise<Result<VerificationState>> {
  const claim = dependencies.tokens.read(token, dependencies.clock());
  if (claim === null) return fail('verification_invalid');
  const found = await dependencies.users.byId(claim.authUserId);
  if (found === null) return fail('verification_invalid');
  const verified =
    (await dependencies.identity.accountOf(claim.authUserId)) !== null;
  // The registration function refuses the `open` ground under a closed
  // policy, so the page says so before the person chooses a password.
  if (
    !verified &&
    (await dependencies.identity.registrationPolicy()) !== 'open'
  )
    return fail('registration_closed');
  return ok({ email: found.email, verified });
}

/**
 * Proves the address of one pending sign-up, sets the password that the
 * person chooses, and makes the account.
 *
 * An expired, a forged and a replaced token all answer one refusal. The first
 * use must give a password, and the consent when the installation names its
 * legal documents. A later use of a valid token answers the account that the
 * first use made, and ignores its password.
 */
export async function verifyOpen(
  dependencies: OpenRegistrationDependencies,
  token: string,
  input: VerificationInput,
): Promise<Result<Verified>> {
  const claim = dependencies.tokens.read(token, dependencies.clock());
  if (claim === null) return fail('verification_invalid');
  const { authUserId, ref } = claim;
  const { users } = dependencies;
  const found = await users.byId(authUserId);
  if (found === null) return fail('verification_invalid');
  const existing = async (
    accountId: string,
    email: string,
    emailVerified: boolean,
  ): Promise<Result<Verified>> => {
    if (!emailVerified) await users.markVerified(authUserId);
    return ok({ authUserId, accountId, email, created: false, ref });
  };
  const linked = await dependencies.identity.accountOf(authUserId);
  if (linked !== null)
    return existing(linked, found.email, found.emailVerified);
  // A password that sign-in would refuse counts as no password.
  if (input.password === null || passwordProblem(input.password) !== null)
    return fail('verification_password_required');
  const documents = await dependencies.documents();
  if (documents !== null && !consentMatches(documents, input.consent))
    return fail('consent_required');
  if (await dependencies.breached(input.password))
    return fail('password_breached');
  // The hash is made outside the lock, so the lock is held only for short
  // storage work.
  const hash = await users.hash(input.password);
  const address = normalizeEmail(found.email) ?? found.email;
  return dependencies.serialize(registrationKey(address), async () => {
    // Read again under the lock: another verification can have made the
    // account, and a sign-up can have replaced the identity user.
    // The link can expire while this request waits for the lock.
    if (dependencies.tokens.read(token, dependencies.clock()) === null)
      return fail('verification_invalid');
    const user = await users.byId(authUserId);
    if (user === null) return fail('verification_invalid');
    const before = await dependencies.identity.accountOf(authUserId);
    if (before !== null)
      return existing(before, user.email, user.emailVerified);
    await users.setPassword(authUserId, hash);
    const made = await registerAccount(dependencies.identity, {
      authUserId,
      ground: { kind: 'open' },
      accountId: randomUUID(),
      workspaceId: randomUUID(),
      workspaceName: personalWorkspaceName,
      newAccount: dependencies.newAccount,
    });
    if (!made.ok) return fail(made.error.code);
    if (documents !== null && input.consent !== null)
      await dependencies.recordConsent(made.value, input.consent);
    // The account exists, so the address counts as proved from now on and the
    // person can sign in.
    await users.markVerified(authUserId);
    return ok({
      authUserId,
      accountId: made.value,
      email: user.email,
      created: true,
      ref,
    });
  });
}

/**
 * Whether the installation takes a sign-up now: the policy is open and a
 * message can go. A sign-up proves its address by a link in a message, so
 * with no transport, for example a stored one that a changed server secret
 * cannot open, a sign-up would make a pending account that nobody can finish.
 */
export async function openRegistration(
  identity: { registrationPolicy(): Promise<RegistrationPolicy> },
  mail: Pick<Mailer, 'available'>,
): Promise<boolean> {
  return (
    (await identity.registrationPolicy()) === 'open' && (await mail.available())
  );
}
