/** Who a person is: sign-up, sign-in, consent, and the budgets of both. */
import { canonicalEmail, readConsent } from '@tidynotebook/core';
import type { Logger } from '@tidynotebook/logging';
import { canonicalAddressUsers } from '@tidynotebook/storage-server';
import type pg from 'pg';
import { createAnalytics } from '../analytics/index.ts';
import {
  assistantConnectedReporter,
  signInReporter,
} from '../analytics/observer.ts';
import { asksNotToTrack } from '../analytics/privacy.ts';
import type { Analytics } from '../analytics/recorder.ts';
import {
  accountNeedsConsent,
  createIdentityAdapter,
  type ConsentAccess,
} from '../auth/actor.ts';
import {
  createAuth,
  createAuthPool,
  type AuthLogRecord,
  type AuthOptions,
} from '../auth/better-auth.ts';
import { openConsentWatch } from '../auth/consent-watch.ts';
import { createMailBudgets } from '../auth/mail-budgets.ts';
import { providerSignIn } from '../auth/provider-sign-in.ts';
import { sessionAllowedBy } from '../auth/registration.ts';
import type { ServerConfig } from '../config.ts';
import type { InstallationSettings } from '../installation-settings.ts';
import { databaseAttemptCounter } from '../plugins/attempt-store.ts';
import { unwrapDomain } from '../plugins/problem.ts';
import { shareErrorBudget } from '../telemetry/error-budget.ts';
import type { CompositionContext } from './context.ts';
import type { Stores } from './stores.ts';

export type Authentication = Awaited<ReturnType<typeof openAuthentication>>;

export async function openAuthentication(
  { config, options, opened, log }: CompositionContext,
  { identity, coordination, switched }: Stores,
  settings: InstallationSettings,
) {
  const attempts = databaseAttemptCounter(coordination);
  // The Sentry adapter starts before the database, so it counts alone until
  // here. From now on every replica counts the errors in one budget.
  shareErrorBudget(attempts);
  const { strangerMail, signUpBudget } = createMailBudgets({
    mail: settings.mailer,
    attempts,
    config,
    logger: log,
  });
  const authPool = createAuthPool(config);
  opened.push(() => authPool.end());
  // A test passes its own recorder to read the events of the composition.
  const analytics =
    options.analytics ??
    createAnalytics(config.analytics, {
      allowed: (accountIds, read) =>
        identity.usageAnalyticsAllowedAccounts(accountIds, read),
      logger: log,
      switchedOff: () => switched.isOff('product-analytics'),
      appVersion: config.hostedPlanWriterIdentity.buildCommit,
    });
  opened.push(() => analytics.close());
  // The consent of an account to the current legal documents (record 0120).
  const consent: ConsentAccess = {
    documents: async () => (await settings.legal()).documents,
    accepted: async (actor) => unwrapDomain(await readConsent(identity, actor)),
  };
  const consentWatch = openConsentWatch({
    documents: () => consent.documents(),
    intervalMs: 2000,
  });
  opened.push(() => Promise.resolve(consentWatch.close()));
  const canonicalOwner = (email: string) =>
    canonicalOwnerOf(authPool, identity, email);
  // Sign-up is enabled inside the protocol library, but its public route is
  // not mounted. The one registration path of `auth/registration.ts` calls
  // it. The session hook asks the account store before every new session, so
  // only an enabled account gets one (record 0111).
  const authOptions: AuthOptions = {
    mail: strangerMail,
    allowSignUp: true,
    sessionAllowed: sessionAllowedBy(identity),
    consentPending: async (authUserId) => {
      const served = await identity.sessionStanding(authUserId);
      return served === null || accountNeedsConsent(consent, served.accountId);
    },
    providerSignIn: providerSignIn({
      identity: switched.signUpStore,
      canonicalOwner,
      newAccount: config.accounts,
      serialize: (key, run) => coordination.runRegistrationSerialized(key, run),
      onAccountMade: accountMadeReporter(analytics, config.accounts),
    }),
    onSessionStarted: signInReporter(analytics, identity),
    onAssistantConnected: assistantConnectedReporter(analytics, identity),
    log: (record) => {
      recordAuthLog(log, record);
    },
    onBreachUnavailable: () => {
      log.emit('auth.breach_check_unavailable', {});
    },
    attempts,
    oauth: { attempts, pool: authPool },
    ...(options.oauthFetch === undefined
      ? {}
      : { oauthFetch: options.oauthFetch }),
  };
  const auth = await createAuth(config, authOptions, authPool);
  opened.push(() => auth.close());
  return {
    attempts,
    strangerMail,
    signUpBudget,
    authPool,
    analytics,
    consent,
    consentWatch,
    canonicalOwner,
    authOptions,
    auth,
  };
}

/** Resolves the actor of a request from its session, key or token. */
export function identityAdapterOf(
  { config }: CompositionContext,
  { identity }: Stores,
  { auth, attempts, consent }: Authentication,
) {
  return createIdentityAdapter({
    auth: auth.auth,
    identity,
    servedOrigins: config.servedOrigins,
    // The operator API of record 0190. With no secret every operator
    // operation answers operator_off, and a wrong token counts in the shared
    // attempt counter.
    operator: {
      token: config.operatorToken,
      attempts,
      windowMs: config.rateLimit.windowSeconds * 1000,
      max: config.rateLimit.max,
    },
    consent,
  });
}

/**
 * The address of an account whose canonical form is the one of `email`,
 * other than `email` itself, or `null`. A pending identity user counts for
 * nothing, because no account links it.
 */
async function canonicalOwnerOf(
  pool: pg.Pool,
  identity: { accountOf(authUserId: string): Promise<string | null> },
  email: string,
): Promise<string | null> {
  const canonical = canonicalEmail(email);
  if (canonical === null) return null;
  for (const user of await canonicalAddressUsers(pool, canonical)) {
    if (user.email === email) continue;
    if ((await identity.accountOf(user.id)) !== null) return user.email;
  }
  return null;
}

/** Reports an account that a sign-in with Google made. */
function accountMadeReporter(
  analytics: Analytics,
  accounts: ServerConfig['accounts'],
) {
  return (accountId: string, headers: Headers | undefined): void => {
    const context = {
      accountId,
      doNotTrack: headers === undefined ? false : asksNotToTrack(headers),
    };
    analytics.capture(context, 'account.signed_up', { method: 'google' });
    if ((accounts.trialSeconds ?? 0) > 0)
      analytics.capture(context, 'trial.started', {});
  };
}

/** Writes a record of the protocol library into the application log. */
function recordAuthLog(log: Logger, record: AuthLogRecord): void {
  const source = { source: 'better-auth' } as const;
  if (record.level === 'error') log.emit('auth.failed', source);
  else if (record.level === 'warn') log.emit('auth.warning', source);
  else if (record.level === 'info') log.emit('auth.info', source);
  else log.emit('auth.debug', source);
}
