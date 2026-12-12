/**
 * The public operations that make an account (record 0108).
 *
 * First-run setup makes the first account, an administrator, while no account
 * exists. The registration of an invited person makes a member for the
 * address of the invitation. Both go through `registerIdentity`, the one
 * registration path, and both start the session of the new account after it
 * exists. An open sign-up and its verification (record 0114) live in
 * `open-registration.ts`. A short-lived browser proof can continue once after
 * verification (0239); otherwise the person signs in with a password.
 * None of these operations declares a security scheme, so each applies the
 * origin rule itself.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type {
  ConsentVersions,
  NewAccountSettings,
  WelcomeNoteStore,
} from '@tidynotebook/core';
import {
  consentMatches,
  passwordProblem,
  readInvitation,
  verifyActor,
} from '@tidynotebook/core';
import type { IdentityStoreHandle } from '@tidynotebook/storage-server';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import {
  DomainProblemError,
  ForbiddenError,
  RequestContractError,
  SetupCodeInvalidError,
} from '../plugins/problem.ts';
import { setupCodeMatches } from './setup-code.ts';
import { readProperty } from '../values.ts';
import { requireWriteOrigin } from './actor.ts';
import { createServerLogger } from '../logging.ts';
import { requestLogContext } from '../log-context.ts';
import { toRequestHeaders, type TidyNotebookAuth } from './better-auth.ts';
import {
  pendingRegistrationUserHeader,
  verifiedRegistrationUserHeader,
} from './registration-continuation.ts';
import { secretDigest } from './publication-secrets.ts';
import { tryRegistrationContinuation } from './registration-continuation-result.ts';
import { registerIdentity, startSession } from './registration.ts';
import { seedWelcomeNote } from './welcome-note.ts';
import {
  openRegistration,
  sendAfterAnswer,
  signUpOpen,
  verifyOpen,
  type OpenRegistrationDependencies,
} from './open-registration.ts';
import type { ServedOrigin } from '../served-origins.ts';
import { analyticsOffRecorder, type Analytics } from '../analytics/recorder.ts';
import { asksNotToTrack } from '../analytics/privacy.ts';

const jsonMediaType = 'application/json';

function text(value: unknown, key: string): string {
  const member = readProperty(value, key);
  if (typeof member !== 'string' || member === '')
    throw new Error(`Tidy Notebook: validated input has no ${key}.`);
  return member;
}

/** A string member of a validated body, or `undefined` when it is absent. */
function optionalText(value: unknown, key: string): string | undefined {
  const member = readProperty(value, key);
  return typeof member === 'string' ? member : undefined;
}

/** The consent of a validated body, or `null` when it carries none. */
function consentOf(body: unknown): ConsentVersions | null {
  const consent = readProperty(body, 'consent');
  return consent === undefined
    ? null
    : {
        termsVersion: text(consent, 'termsVersion'),
        privacyVersion: text(consent, 'privacyVersion'),
      };
}

/** The one refusal of an invitation, whatever its cause. */
function invitationRefused(): DomainProblemError {
  return new DomainProblemError({ code: 'invitation_invalid', fileIds: [] });
}

/** What the account operations of a first run and a registration need. */
export type SetupDependencies = {
  readonly auth: TidyNotebookAuth;
  readonly identity: IdentityStoreHandle;
  readonly content: WelcomeNoteStore;
  /** The served origins of the deployment, from `config.servedOrigins`. */
  readonly servedOrigins: readonly ServedOrigin[];
  /** The controls that a new account starts with (record 0189). */
  readonly newAccount: NewAccountSettings;
  /** What an open sign-up and its verification need (record 0114). */
  readonly open: Omit<
    OpenRegistrationDependencies,
    'auth' | 'identity' | 'accounts' | 'newAccount' | 'revokeContinuation'
  >;
  /** The product analytics recorder. Absent means analytics is off. */
  readonly analytics?: Analytics;
  /**
   * The site key of the Turnstile widget, or `null` when the installation
   * has no Turnstile check (record 0261).
   */
  readonly turnstileSiteKey: string | null;
  /** Whether the browser sends its error reports to the ingest. */
  readonly errorReports: boolean;
  /**
   * The code that the first account must give, or `null` when it needs none.
   * `setup-code.ts` describes it.
   */
  readonly setupCode: string | null;
};

/** Builds the public operations that make an account. */
export function createSetupHandlers(
  dependencies: SetupDependencies,
): HandlerMap {
  const { auth, identity, content, servedOrigins } = dependencies;
  const open: OpenRegistrationDependencies = {
    ...dependencies.open,
    auth,
    identity,
    accounts: identity,
    newAccount: dependencies.newAccount,
    revokeContinuation: async (authUserId) => {
      const headers = new Headers();
      headers.set(verifiedRegistrationUserHeader, authUserId);
      await auth.api.revokeRegistrationContinuation({ headers });
    },
  };

  const analytics = dependencies.analytics ?? analyticsOffRecorder;
  const trial = (dependencies.newAccount.trialSeconds ?? 0) > 0;
  /** Reports a new account, and its trial when new accounts get one. */
  const reportMade = (
    accountId: string,
    method: 'open' | 'invitation',
    request: FastifyRequest,
  ): void => {
    const context = { accountId, doNotTrack: asksNotToTrack(request.headers) };
    analytics.capture(context, 'account.signed_up', { method });
    if (trial) analytics.capture(context, 'trial.started', {});
  };

  /** Writes the welcome note into the personal workspace of an account. */
  const welcome = async (
    accountId: string,
    request: FastifyRequest,
  ): Promise<void> => {
    const [membership] = await identity.memberships(accountId);
    if (membership !== undefined)
      await seedWelcomeNote(
        content,
        accountId,
        membership.workspaceId,
        (code) =>
          createServerLogger(request.log)
            .bind(requestLogContext(request))
            .emit(
              code === 'unexpected'
                ? 'welcome_note.failed'
                : 'welcome_note.refused',
              { code },
            ),
      );
  };

  return {
    getSetupStatus: async (): Promise<HandlerResult> => {
      const initialized = await identity.hasAccount();
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: {
          initialized,
          setupCodeRequired: !initialized && dependencies.setupCode !== null,
          newAccountTrialSeconds: dependencies.newAccount.trialSeconds ?? null,
          openRegistration: await openRegistration(identity, open.mail),
          // A reset link goes by mail, so a reset needs a transport (record
          // 0141).
          passwordReset: await dependencies.open.mail.available(),
          legalDocuments: await dependencies.open.documents(),
          turnstileSiteKey: dependencies.turnstileSiteKey,
          errorReports: dependencies.errorReports,
          analytics:
            analytics.policy === null
              ? null
              : {
                  minPriority: analytics.policy.minPriority,
                  disabledEvents: [...analytics.policy.disabledEvents],
                },
        },
      };
    },

    createOwner: async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<HandlerResult> => {
      // This is a write that a stranger can reach, and it answers with a
      // session cookie. It reads the one served origin list of
      // [decision 0039](https://github.com/tidynotebook/tidynotebook/blob/f6a81621c7116d9cdf87f1a5bb3bfd2811a90afe/docs/decisions/0039-one-list-of-served-origins.md),
      // the same list that every guarded write reads, so no page of another
      // origin can start the installation on behalf of the person who runs it.
      requireWriteOrigin(servedOrigins, request);
      if (await identity.hasAccount())
        throw new ForbiddenError('The first account already exists.');
      if (
        dependencies.setupCode !== null &&
        !setupCodeMatches(
          dependencies.setupCode,
          optionalText(request.body, 'setupCode'),
        )
      )
        throw new SetupCodeInvalidError();
      const email = text(request.body, 'email');
      const password = text(request.body, 'password');
      const made = await registerIdentity(
        auth,
        identity,
        {
          email,
          name: email,
          password,
          ground: { kind: 'first-run' },
          newAccount: dependencies.newAccount,
        },
        open.serialize,
      );
      if (!made.ok) {
        if (made.error.code === 'password_breached')
          throw new DomainProblemError(made.error);
        throw new ForbiddenError('The first account already exists.');
      }
      // The one welcome note is written through the same commit path that the
      // create operation uses, so it has a revision and reaches every device.
      await welcome(made.value.accountId, request);
      const cookies = await startSession(auth, made.value.email, password);
      if (cookies.length === 0)
        throw new Error('Tidy Notebook: the first account got no session.');
      reply.header('set-cookie', [...cookies]);
      return {
        status: 201,
        mediaType: jsonMediaType,
        body: { initialized: true },
      };
    },

    readInvitation: async (request): Promise<HandlerResult> => {
      requireWriteOrigin(servedOrigins, request);
      const token = text(request.body, 'invitation');
      const read = await readInvitation(identity, secretDigest.digest(token));
      if (!read.ok) throw invitationRefused();
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: { email: read.value },
      };
    },

    registerAccount: async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<HandlerResult> => {
      requireWriteOrigin(servedOrigins, request);
      const token = text(request.body, 'invitation');
      const password = text(request.body, 'password');
      const digest = secretDigest.digest(token);
      // The address comes from the invitation, so the person cannot change it
      // while they accept. The registration function checks the invitation
      // again under its row lock, so a read here that races a revocation still
      // makes nothing.
      const address = await readInvitation(identity, digest);
      if (!address.ok) throw invitationRefused();
      // An invited person accepts the current terms and privacy notice when
      // the installation names them, as a sign-up does (record 0120).
      const documents = await dependencies.open.documents();
      const consent = consentOf(request.body);
      if (documents !== null && !consentMatches(documents, consent))
        throw new DomainProblemError({
          code: 'consent_required',
          fileIds: [],
        });
      const name = readProperty(request.body, 'name');
      const made = await registerIdentity(
        auth,
        identity,
        {
          email: address.value,
          name: typeof name === 'string' && name !== '' ? name : address.value,
          password,
          ground: { kind: 'invitation', tokenDigest: digest },
          newAccount: dependencies.newAccount,
        },
        open.serialize,
      );
      if (!made.ok) {
        if (
          made.error.code === 'password_breached' ||
          made.error.code === 'collaboration_off' ||
          made.error.code === 'member_limit'
        )
          throw new DomainProblemError(made.error);
        throw invitationRefused();
      }
      const actor = verifyActor(made.value.accountId, []);
      if (documents !== null && consent !== null && actor.ok)
        await identity.account(actor.value, (tx) => tx.recordConsent(consent));
      await welcome(made.value.accountId, request);
      reportMade(made.value.accountId, 'invitation', request);
      const cookies = await startSession(auth, made.value.email, password);
      if (cookies.length === 0)
        throw new Error('Tidy Notebook: the new account got no session.');
      reply.header('set-cookie', [...cookies]);
      return {
        status: 201,
        mediaType: jsonMediaType,
        body: { registered: true },
      };
    },

    getSignUpChallenge: async (): Promise<HandlerResult> => {
      if (!(await openRegistration(identity, open.mail)))
        throw new DomainProblemError({
          code: 'registration_closed',
          fileIds: [],
        });
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: open.challenges.issue(open.clock()),
      };
    },

    signUpAccount: async (request, reply): Promise<HandlerResult> => {
      requireWriteOrigin(servedOrigins, request);
      const name = readProperty(request.body, 'name');
      const proof = readProperty(request.body, 'proof');
      const turnstileToken = readProperty(request.body, 'turnstileToken');
      const password = text(request.body, 'password');
      // The contract counts characters and the library counts code units, so
      // a password of many emoji passes one and fails the other. It is refused
      // here, before the address is read, with the same answer for every
      // address.
      if (passwordProblem(password) !== null)
        throw new RequestContractError('body', [
          { path: '/password', message: 'use 15 to 512 characters' },
        ]);
      const failure = () =>
        createServerLogger(request.log)
          .bind(requestLogContext(request))
          .emit('auth.failed', { source: 'better-auth' });
      let cookies: readonly string[] = [];
      const taken = await signUpOpen(
        open,
        {
          email: text(request.body, 'email'),
          password,
          name: typeof name === 'string' && name !== '' ? name : null,
          proof: {
            challenge: text(proof, 'challenge'),
            solution: text(proof, 'solution'),
          },
          turnstileToken:
            typeof turnstileToken === 'string' ? turnstileToken : null,
          clientAddress: request.ip,
          consent: consentOf(request.body),
        },
        async (authUserId) => {
          const headers = toRequestHeaders(request);
          headers.set(pendingRegistrationUserHeader, authUserId ?? '');
          const continuation = await tryRegistrationContinuation(
            () =>
              auth.api.beginRegistrationContinuation({
                headers,
                asResponse: true,
              }),
            failure,
          );
          cookies = continuation?.cookies ?? [];
        },
      );
      if (!taken.ok) throw new DomainProblemError(taken.error);
      if (taken.value !== null)
        sendAfterAnswer(reply.raw, open.mail, taken.value, () => {
          createServerLogger(request.log)
            .bind(requestLogContext(request))
            .emit('auth.sign_up_mail_failed', {});
        });
      if (cookies.length > 0) reply.header('set-cookie', [...cookies]);
      return {
        status: 202,
        mediaType: jsonMediaType,
        body: { accepted: true },
      };
    },

    verifyAddress: async (request, reply): Promise<HandlerResult> => {
      requireWriteOrigin(servedOrigins, request);
      const password = readProperty(request.body, 'password');
      const verified = await verifyOpen(open, text(request.body, 'token'), {
        password: typeof password === 'string' ? password : null,
        sameBrowser: async (authUserId) => {
          const headers = toRequestHeaders(request);
          headers.set(verifiedRegistrationUserHeader, authUserId);
          try {
            const answer: unknown =
              await auth.api.checkRegistrationContinuation({ headers });
            return readProperty(answer, 'matches') === true;
          } catch {
            // Without the answer the browser counts as another one, which
            // asks for a new password and makes nothing that it should not.
            createServerLogger(request.log)
              .bind(requestLogContext(request))
              .emit('auth.failed', { source: 'better-auth' });
            return false;
          }
        },
      });
      if (!verified.ok) throw new DomainProblemError(verified.error);
      if (verified.value.created) {
        await welcome(verified.value.accountId, request);
        reportMade(verified.value.accountId, 'open', request);
      }
      // Only the use that made the account in the browser of the sign-up
      // continues into a session.
      if (!verified.value.continues)
        return {
          status: 200,
          mediaType: jsonMediaType,
          body: { email: verified.value.email },
        };
      const headers = toRequestHeaders(request);
      headers.set(verifiedRegistrationUserHeader, verified.value.authUserId);
      const continuation = await tryRegistrationContinuation(
        () =>
          auth.api.completeRegistrationContinuation({
            headers,
            asResponse: true,
          }),
        () =>
          createServerLogger(request.log)
            .bind(requestLogContext(request))
            .emit('auth.failed', { source: 'better-auth' }),
      );
      if (continuation !== null && continuation.cookies.length > 0)
        reply.header('set-cookie', continuation.cookies);
      const signedIn = continuation?.signedIn === true;
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: {
          email: verified.value.email,
          ...(signedIn ? { signedIn: true } : {}),
        },
      };
    },
  };
}
