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
 * sign-up then signs in with that password. Verifications, sign-ups and
 * registrations of one address run one at a time, on every server.
 *
 * **One answer for every address.** A new address, a pending address and an
 * address that already signs in all end in the same success, so a stranger
 * learns nothing about an address. A pending address is replaced with its
 * password, so a person who signed up first with the address of another
 * person keeps nothing. An address that already signs in gets a message to its
 * owner. Each branch hashes one password and sends one message after the
 * answer, so neither the time nor the status of the answer shows the branch
 * or depends on the mail server. A password of the wrong length and a
 * leaked password are refused before the address is read, so these refusals
 * are the same for every address as well.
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
 * one challenge of this server (record 0115). The proof is checked before the
 * address is read, and a challenge counts once.
 *
 * **An optional Turnstile check.** When the installation turns it on, a
 * sign-up carries a token of the Cloudflare Turnstile widget, and the server
 * checks it before the proof of work and before the address is read (record
 * 0261). The refusal is the same for every address.
 *
 * **Consent to the legal documents.** When the installation names its terms
 * and its privacy notice, a sign-up names the versions that the person
 * accepted (record 0120). The link carries them, and the account stores them
 * when the link makes it in the browser of the sign-up. In another browser
 * the first sign-in asks the owner of the address.
 *
 * **One message budget for each address.** The transport of this module is
 * the budgeted transport of `mail.ts`, so a message counts against a limit of
 * the target address and a sign-up cannot flood the mailbox of another
 * person. Over the limit the sign-up still answers the same and sends nothing
 * (record 0141).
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
  WorkspaceAdminStore,
} from '@tidynotebook/core';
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
} from '@tidynotebook/core';
import { rethrowAuthError, type TidyNotebookAuth } from './better-auth.ts';
import type { Mailer, MailMessage } from './mail.ts';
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

/** What open registration needs from the composition. */
export type OpenRegistrationDependencies = {
  readonly auth: TidyNotebookAuth;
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
  /**
   * The address of an account whose canonical form is the one of `email`,
   * other than `email` itself, or `null` for none.
   */
  readonly canonicalOwner: (email: string) => Promise<string | null>;
  /** The challenges of the proof of work (record 0115). */
  readonly challenges: SignUpChallenges;
  /**
   * Whether a Turnstile token passes, for the client address of the
   * sign-up, or `null` when the installation has no Turnstile check (record
   * 0261).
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
  /** The controls that a new account starts with (record 0189). */
  readonly newAccount: NewAccountSettings;
  /** The lock of one address. See `registrationKey`. */
  readonly serialize: Serialize;
  /** Removes the browser proof of a pending identity user. */
  readonly revokeContinuation: (authUserId: string) => Promise<void>;
  readonly clock: () => Date;
};

/** What a person gives to sign up. */
export type SignUpInput = {
  readonly email: string;
  readonly password: string;
  readonly name: string | null;
  readonly proof: ProofAttempt;
  /** The token of the Turnstile widget, or `null` when the form sent none. */
  readonly turnstileToken: string | null;
  /** The client address that this server resolved for the request. */
  readonly clientAddress: string;
  /** The versions of the legal documents that the person accepted. */
  readonly consent: ConsentVersions | null;
};

/** The address of the page that opens a verification link. */
export function verificationLink(origin: string, token: string): string {
  return `${origin}/verify#${token}`;
}

/**
 * Stores the browser proof of one sign-up (0239). It gets the new identity
 * user, or `null` for every other accepted sign-up, which stores a proof that
 * names no user. It runs under the lock of the address, so a verification
 * never runs between the new identity user and its proof.
 */
export type IssueProof = (authUserId: string | null) => Promise<void>;

/**
 * Takes one sign-up. The answer is the same success for every address, and
 * a refusal only for a closed policy, a Turnstile token that fails, a used
 * proof of work, a leaked password or a used daily message budget. The caller checks the length of the
 * password before, so that refusal is the same for every address too.
 *
 * The success holds the one message of the sign-up, or `null`. The caller
 * sends it after the answer, so neither the status nor the time of the
 * answer depends on the mail server.
 */
export async function signUpOpen(
  dependencies: OpenRegistrationDependencies,
  input: SignUpInput,
  issueProof: IssueProof,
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
  const documents = await dependencies.documents();
  if (documents !== null && !consentMatches(documents, input.consent))
    return fail('consent_required');
  if (await dependencies.breached(input.password))
    return fail('password_breached');
  // After every refusal that a script can cause, so a refused sign-up never
  // takes a message of the budget.
  if (
    dependencies.signUpBudget !== null &&
    !(await dependencies.signUpBudget())
  )
    return fail('sign_ups_paused');
  const { auth, identity } = dependencies;
  const context = await auth.$context;
  // Every accepted sign-up asks the breach service once and hashes once,
  // before the address is read and outside the lock, so the time does not
  // show the branch and the lock is held only for short storage work.
  const hash = await context.password.hash(input.password);
  const email = signUpEmail(input.email);
  if (email === null) {
    await issueProof(null);
    return ok(null);
  }
  // The lookup, the replacement, the new identity user and its proof run
  // under the lock of the address. A verification of a pending identity user
  // waits, so it cannot link one that this sign-up replaces.
  const outcome = await dependencies.serialize(
    registrationKey(email),
    async (): Promise<
      | { readonly kind: 'notify'; readonly to: string }
      | { readonly kind: 'made'; id: string }
    > => {
      const existing = await context.internalAdapter
        .findUserByEmail(email)
        .catch(rethrowAuthError);
      const action = openSignUpAction(
        existing === null
          ? null
          : { linked: (await identity.accountOf(existing.user.id)) !== null },
      );
      const owner =
        action === 'notify' ? email : await dependencies.canonicalOwner(email);
      if (owner !== null) {
        // The same work as a new sign-up: one proof, and one message after
        // the lock.
        await issueProof(null);
        return { kind: 'notify', to: owner };
      }
      const made = await createIdentityUser(
        auth,
        email,
        input.name ?? email,
        hash,
        action === 'replace' && existing !== null ? existing.user.id : null,
      );
      await issueProof(made);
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
  const token = dependencies.tokens.issue(
    authUserId,
    expiresAt,
    documents === null ? null : input.consent,
  );
  return ok(
    verificationMessage({
      supportUrl: dependencies.mail.supportUrl ?? null,
      to: email,
      origin: dependencies.origin,
      link: verificationLink(dependencies.origin, token),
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

/**
 * Makes the pending identity user of a sign-up with the hash that the sign-up
 * already made, as the sign-up of the library does, so the password is
 * neither checked nor hashed a second time.
 */
async function createIdentityUser(
  auth: TidyNotebookAuth,
  email: string,
  name: string,
  hash: string,
  replaced: string | null,
): Promise<string> {
  const context = await auth.$context;
  // The removal of a replaced pending user, the new user and its password
  // are one write. No failure leaves a user that could never finish, and a
  // failure keeps the link of the replaced user.
  const user = await runWithTransaction(context.adapter, async () => {
    if (replaced !== null) await context.internalAdapter.deleteUser(replaced);
    const made = await context.internalAdapter.createUser(
      { email, name, emailVerified: false },
      { method: 'email-password' },
    );
    await context.internalAdapter.linkAccount({
      userId: made.id,
      providerId: 'credential',
      accountId: made.id,
      password: hash,
    });
    return made;
  }).catch(rethrowAuthError);
  return user.id;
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
  const address = normalizeEmail(found.email) ?? found.email;
  return dependencies.serialize(registrationKey(address), async () => {
    // Read again under the lock: another verification can have made the
    // account, and a sign-up can have replaced the identity user.
    // The link can expire while this request waits for the lock.
    if (dependencies.tokens.read(token, dependencies.clock()) === null)
      return fail('verification_invalid');
    const user = await context.internalAdapter
      .findUserById(authUserId)
      .catch(rethrowAuthError);
    if (user === null) return fail('verification_invalid');
    const before = await dependencies.identity.accountOf(authUserId);
    if (before !== null)
      return existing(before, user.email, user.emailVerified);
    // The proof can expire or go while this request waits for the lock. The
    // browser then counts as another one, which must set a password.
    if (hash === null && !(await access.sameBrowser(authUserId)))
      return fail('verification_password_required');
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
    // In the browser of the sign-up, the account keeps the versions that the
    // person accepted there. In another browser, the person at the link did
    // not accept them, so the first sign-in asks the owner of the address.
    // A version raised since the sign-up also asks again at the first sign-in.
    const consent = hash === null ? claim.consent : null;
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
