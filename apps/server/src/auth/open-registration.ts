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
 * gets a message to its owner. Each branch sends one message, and the answer
 * of each waits for the mail service in the same way.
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
 * person. The sign-up takes its message from the budget before it reads or
 * changes anything about the address. Over the limit it still answers the
 * same, sends nothing and changes nothing, so the link of an earlier message
 * keeps its use and no pending user without a message stops a sign-in with
 * Google.
 *
 * **A sign-up says when its message cannot go.** The answer waits for the
 * mail service. When the mail quota has no room, or the mail service does not
 * take the message in time, the sign-up is refused with `sign_ups_paused` and
 * its pending identity user is removed. A pending user with no message would
 * stop a sign-in with Google, because a Google identity never joins an
 * address that nobody proved. Every address gets one message, whether it has
 * an account or not, so the refusal states nothing about an address.
 */
import { randomUUID } from 'node:crypto';
import { runWithTransaction } from '@better-auth/core/context';
import type { Auth, BetterAuthOptions } from 'better-auth';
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
import { rethrowAuthError } from './storage-failure.ts';
import type { MailMessage } from '@tidynotebook/mail';
import type { BudgetedMailer, Mailer, ReservedMessage } from './mail.ts';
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
  /** Removes a pending user. */
  removePending(authUserId: string): Promise<void>;
  /** Sets the password hash of a user, with or without a password before. */
  setPassword(authUserId: string, hash: string): Promise<void>;
  markVerified(authUserId: string): Promise<void>;
  hash(password: string): Promise<string>;
};

/** The identity users of the Better Auth instance of this server. */
export function identityUsers<Options extends BetterAuthOptions>(
  auth: Pick<Auth<Options>, '$context'>,
): IdentityUsers {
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
    removePending: async (authUserId) => {
      await (
        await context
      ).internalAdapter
        .deleteUser(authUserId)
        .catch(rethrowAuthError);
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
  readonly mail: BudgetedMailer;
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

/** The one message of a sign-up. */
export type SignUpLetter = {
  readonly message: MailMessage;
  /** Sends the message, which the budget of its mailbox already counts. */
  readonly send: ReservedMessage['send'];
  /** The pending user that the message proves, or `null` for a notice. */
  readonly pending: { readonly id: string; readonly email: string } | null;
};

/**
 * Takes one sign-up. The answer is the same success for every address, and
 * a refusal only for a closed policy, a Turnstile token that fails or a used
 * proof of work.
 *
 * The success holds the one message of the sign-up, or `null` when none goes.
 * The caller sends it with `sendSignUpMessage` before the answer.
 */
export async function signUpOpen(
  dependencies: OpenRegistrationDependencies,
  input: SignUpInput,
): Promise<Result<SignUpLetter | null>> {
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
  const email = signUpEmail(input.email);
  if (email === null) return ok(null);
  // A notice goes to another spelling of the same mailbox, and every spelling
  // of a mailbox shares one budget. So the budget is known before the lookup.
  const reserved = await dependencies.mail.reserve(email);
  if (reserved === null) return ok(null);
  try {
    const letter = await writeSignUp(dependencies, email, input);
    return ok({ ...letter, send: reserved.send });
  } catch (error) {
    await reserved.giveBack();
    throw error;
  }
}

/** Makes the pending user of a sign-up when it needs one, and its message. */
async function writeSignUp(
  dependencies: OpenRegistrationDependencies,
  email: string,
  input: Pick<SignUpInput, 'name' | 'ref'>,
): Promise<Omit<SignUpLetter, 'send'>> {
  const { users, identity } = dependencies;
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
    return {
      message: signUpAttemptMessage({
        to: outcome.to,
        origin: dependencies.origin,
        supportUrl: dependencies.mail.supportUrl ?? null,
      }),
      pending: null,
    };
  const authUserId = outcome.id;
  const expiresAt = new Date(
    dependencies.clock().getTime() + dependencies.pendingHours * 3_600_000,
  );
  const token = dependencies.tokens.issue(authUserId, expiresAt, input.ref);
  return {
    message: verificationMessage({
      supportUrl: dependencies.mail.supportUrl ?? null,
      to: email,
      origin: dependencies.origin,
      link: verificationLink(dependencies.origin, token, input.ref),
      lifetimeHours: dependencies.pendingHours,
    }),
    pending: { id: authUserId, email },
  };
}

/** How long the answer of a sign-up waits for the mail service. */
const signUpMailWaitMs = 10_000;

/** Whether the mail service takes a message within `waitMs`. */
async function takenInTime(
  { send, message }: Pick<SignUpLetter, 'send' | 'message'>,
  waitMs: number,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, waitMs);
  });
  const sent = send(message).then(
    () => true,
    () => false,
  );
  try {
    return await Promise.race([sent, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends the message of a sign-up. When the mail service does not confirm it
 * within `waitMs`, this removes the pending user and refuses with
 * `sign_ups_paused`. A removal that fails does not change the answer.
 *
 * The mail service can still deliver a message that it confirms too late. Its
 * link then opens nothing, as the link of a replaced sign-up.
 */
export async function sendSignUpMessage(
  dependencies: Pick<OpenRegistrationDependencies, 'users' | 'serialize'> & {
    readonly identity: Pick<RegistrationIdentity, 'accountOf'>;
  },
  letter: SignUpLetter,
  report: {
    /** The message did not go in time. */
    readonly mailFailed: () => void;
    /** The pending user stays, so it can stop a sign-in with Google. */
    readonly removalFailed: (error: unknown) => void;
  },
  waitMs = signUpMailWaitMs,
): Promise<Result<null>> {
  if (await takenInTime(letter, waitMs)) return ok(null);
  report.mailFailed();
  const { pending } = letter;
  // The lock of the address keeps a verification out, so a user that gets its
  // account at this moment stays.
  if (pending !== null)
    await dependencies
      .serialize(registrationKey(pending.email), async () => {
        if ((await dependencies.identity.accountOf(pending.id)) === null)
          await dependencies.users.removePending(pending.id);
      })
      .catch(report.removalFailed);
  return fail('sign_ups_paused');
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
