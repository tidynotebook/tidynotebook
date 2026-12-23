/** The handlers of the contract, with the parts that each group needs. */
import { installationFooterColumns } from '@tidynotebook/ui/public-footer';
import { cloudflareTurnstileVerify } from '../auth/better-auth.ts';
import { googleAccountButtonClientId } from '../auth/google.ts';
import type { MailGate } from '../auth/mail-quota.ts';
import { createSignUpChallenges } from '../auth/proof-of-work.ts';
import { createPublicationHasher } from '../auth/publication-secrets.ts';
import { passwordMatches } from '../auth/registration.ts';
import { createWorkspaceInvitationSeal } from '../auth/seal.ts';
import { createSetupHandlers } from '../auth/setup.ts';
import { turnstilePasses, type TurnstileVerify } from '../auth/turnstile.ts';
import { createVerificationTokens } from '../auth/verification.ts';
import type { ServerConfig } from '../config.ts';
import type { InstallationSettings } from '../installation-settings.ts';
import type { HandlerMap } from '../plugins/register.ts';
import { coordinatedArchiveJobs } from '../routes/archive-jobs.ts';
import { createCollaborationHandlers } from '../routes/collaboration.ts';
import {
  createHandlers,
  type HandlerDependencies,
} from '../routes/handlers.ts';
import { readDebugIds } from '../telemetry/debug-ids.ts';
import type { Authentication } from './authentication.ts';
import type { CompositionContext } from './context.ts';
import type { PublishedPages } from './published-pages.ts';
import type { Realtime } from './realtime.ts';
import type { Stores } from './stores.ts';

type HandlerParts = {
  readonly stores: Stores;
  readonly settings: InstallationSettings;
  readonly mailGate: MailGate;
  readonly access: Authentication;
  readonly realtime: Realtime;
  readonly pages: PublishedPages;
  readonly webDist: string | null;
};

export function handlersOf(
  context: CompositionContext,
  parts: HandlerParts,
): HandlerMap {
  const { config } = context;
  const { stores, settings, access } = parts;
  return {
    ...createHandlers(
      stores.switched.config,
      stores.probes,
      serviceDependencies(context, parts),
    ),
    ...createCollaborationHandlers(config, {
      store: stores.identity,
      attempts: access.attempts,
      mail: settings.mailer,
      seal: createWorkspaceInvitationSeal(config.authSecret),
    }),
    ...setupHandlers(context, parts),
  };
}

function serviceDependencies(
  { config, options, log }: CompositionContext,
  { stores, settings, access, realtime, pages, webDist }: HandlerParts,
): HandlerDependencies {
  const { identity, content, attachments } = stores;
  const { auth } = access.auth;
  return {
    analytics: access.analytics,
    attempts: access.attempts,
    webDebugIds: readDebugIds(webDist),
    channelProviders: stores.notifications.providers,
    recordNotificationReceipt: (id) =>
      stores.notificationWork.recordReceipt(id),
    store: identity,
    settings,
    verifyPassword: (authUserId, password) =>
      passwordMatches(auth, authUserId, password),
    legalChanged: () => void access.consentWatch.refresh(),
    content,
    attachments,
    operator: identity,
    hostedPlans: identity,
    usage: stores.usage,
    archiveJobs: coordinatedArchiveJobs(stores.coordination),
    publications: {
      store: content,
      attachments,
      hasher: createPublicationHasher(auth),
      stylesheets: pages.stylesheets,
      footer: () => publicFooter(config, settings),
      pageScript: pages.script,
      linkPreview: pages.linkPreview,
      // The cause of a reader refusal reaches the operator and reaches no
      // answer.
      recordRefusal: (cause) => {
        log.emit('published.refused', { cause });
      },
    },
    ...(options.lifecycle === undefined
      ? {}
      : { lifecycle: options.lifecycle }),
    noticeProtocols: () => realtime.gateway.offered(),
    legal: {
      // One read of the settings gives the text and the version of a page.
      read: async () => {
        const { texts, summaries, documents } = await settings.legal();
        return {
          texts,
          documents,
          versions: {
            terms: summaries.terms?.version ?? null,
            privacy: summaries.privacy?.version ?? null,
          },
        };
      },
      stylesheets: pages.stylesheets,
    },
  };
}

async function publicFooter(
  config: ServerConfig,
  settings: InstallationSettings,
) {
  const { documents } = await settings.legal();
  return {
    home: config.origin,
    columns: installationFooterColumns(
      documents === null
        ? []
        : [
            { label: 'Terms', href: documents.terms.url },
            { label: 'Privacy', href: documents.privacy.url },
          ],
      { signIn: `${config.origin}/login` },
    ),
  };
}

function setupHandlers(
  { config, options }: CompositionContext,
  { stores, settings, mailGate, access }: HandlerParts,
): HandlerMap {
  const { identity, switched, coordination } = stores;
  return createSetupHandlers({
    auth: access.auth.auth,
    identity: switched.signUpStore,
    content: stores.content,
    servedOrigins: config.servedOrigins,
    newAccount: config.accounts,
    analytics: access.analytics,
    turnstileSiteKey: () => switched.config.turnstile?.siteKey ?? null,
    googleSignIn: config.google !== null,
    googleAccountButton: googleAccountButtonClientId(config.google),
    errorReports: config.browserErrors !== null,
    setupCode: config.setupCode,
    open: {
      mail: access.strangerMail,
      mailRoom: () => mailGate.hasRoom(),
      origin: config.origin,
      pendingHours: config.accounts.pendingHours,
      tokens: createVerificationTokens(config.authSecret),
      documents: async () => (await settings.legal()).documents,
      challenges: createSignUpChallenges(
        config.authSecret,
        config.accounts.proofDifficulty,
      ),
      useChallenge: (digest, expiresAt) =>
        identity.useChallenge(digest, expiresAt),
      humanCheck: humanCheckOf(
        switched.config,
        options.turnstileVerify ?? cloudflareTurnstileVerify,
      ),
      canonicalOwner: access.canonicalOwner,
      breached: access.auth.breached,
      serialize: (key, run) => coordination.runRegistrationSerialized(key, run),
      clock: () => new Date(),
    },
  });
}

/** The Turnstile check of a sign-up. It passes when it is off. */
function humanCheckOf(
  config: Pick<ServerConfig, 'turnstile'>,
  verify: TurnstileVerify,
) {
  return async (token: string | null, clientAddress: string) => {
    const { turnstile } = config;
    return (
      turnstile === null ||
      turnstilePasses(turnstile, token, clientAddress, verify)
    );
  };
}
