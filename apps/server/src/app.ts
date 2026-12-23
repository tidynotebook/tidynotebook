/**
 * Server composition.
 *
 * `composeApp` shows the whole start in its order. Each area of
 * `composition/` opens its own parts, `http-app.ts` builds the HTTP
 * application around them, and `composition/shutdown.ts` holds the order of
 * the stop.
 */
import process from 'node:process';
import type { Logger } from '@tidynotebook/logging';
import type { FastifyInstance } from 'fastify';
import { laterLogger } from './analytics/index.ts';
import type { AppOptions } from './app-options.ts';
import { announceSetupCode } from './auth/setup-code.ts';
import {
  identityAdapterOf,
  openAuthentication,
} from './composition/authentication.ts';
import type { CompositionContext } from './composition/context.ts';
import { handlersOf } from './composition/handlers.ts';
import { startMaintenance } from './composition/maintenance.ts';
import { protocolsOf } from './composition/protocols.ts';
import { publishedPagesOf } from './composition/published-pages.ts';
import { openRealtime } from './composition/realtime.ts';
import { startReminders } from './composition/reminders.ts';
import { resolverWithWelcomeNote } from './composition/request-identity.ts';
import { openSettings } from './composition/settings.ts';
import { createMailGate, hostedMailQuota } from './auth/mail-quota.ts';
import { shutDown } from './composition/shutdown.ts';
import { openStores } from './composition/stores.ts';
import type { ServerConfig } from './config.ts';
import { createAppWithHandlers } from './http-app.ts';
import { createServerLogger } from './logging.ts';
import { createMetrics } from './metrics.ts';
import { webAssetsDirectory } from './plugins/web-application.ts';
import { startUsageWrites, usageFailureEvent } from './usage/writes.ts';

export type { AppOptions } from './app-options.ts';
export { createAppWithHandlers } from './http-app.ts';

/**
 * Builds the application of this release.
 *
 * The composition owns the two identity connections. The Better Auth pool
 * never sets a transaction identity, which is what the row policies of the
 * identity tables expect. The account store always sets one, so every read and
 * write it performs is narrowed to that account and its workspaces. Both pools
 * close when the instance closes.
 */
export async function createApp(
  config: ServerConfig,
  options: Partial<AppOptions> = {},
): Promise<FastifyInstance> {
  // Every store records how to close it the moment it opens, so a failure
  // further down closes what is already open. The composition used to throw
  // with the pools still held, and a process that never listened kept its
  // connections to the database until it was killed.
  const opened: (() => Promise<void>)[] = [];
  try {
    return await composeApp(config, options, opened);
  } catch (error) {
    await closeOpened(opened);
    throw error;
  }
}

/**
 * Closes what a failed composition already opened.
 *
 * The order is the reverse of the order they opened in, which is the order of
 * the `onClose` hook of a running instance, so a store never closes before
 * one that depends on it. A store that cannot close is passed over: it must
 * not hide the failure that started the unwind, because that is the one the
 * operator has to act on.
 */
export async function closeOpened(
  opened: readonly (() => Promise<void>)[],
): Promise<void> {
  for (const close of [...opened].reverse()) {
    try {
      await close();
    } catch {
      // Stated above.
    }
  }
}

/**
 * Opens every area and builds the instance.
 *
 * `opened` collects the close of each part as it opens. `createApp` is the
 * one caller and it owns the unwind, so nothing here has to remember it.
 */
async function composeApp(
  config: ServerConfig,
  options: Partial<AppOptions>,
  opened: (() => Promise<void>)[],
): Promise<FastifyInstance> {
  // Several areas write to the log of the instance, which exists only after
  // they are open.
  const instanceLog: { logger?: Logger } = {};
  const context: CompositionContext = {
    config,
    options,
    opened,
    log: laterLogger(instanceLog),
  };

  const stores = await openStores(context);
  const mailGate = createMailGate({
    quota: config.accounts.planLimits == null ? null : hostedMailQuota,
    counter: stores.coordination,
    logger: context.log,
  });
  const settings = await openSettings(context, stores, mailGate);
  const webDist = webAssetsDirectory(options.webDist);
  const pages = publishedPagesOf(config, webDist);
  const access = await openAuthentication(context, stores, settings);
  const realtime = openRealtime(context, stores, access);
  const adapter = identityAdapterOf(context, stores, access);

  const metrics =
    config.operatorListen === null
      ? undefined
      : createMetrics({ liveConnections: realtime.gateway.streamCount });

  const { logStream, noticeBounds } = options;
  const app: FastifyInstance = await createAppWithHandlers(config, {
    handlers: handlersOf(context, {
      stores,
      settings,
      access,
      realtime,
      pages,
      webDist,
    }),
    identity: resolverWithWelcomeNote(adapter, stores),
    protocols: protocolsOf(context, {
      stores,
      access,
      realtime,
      adapter,
      app: () => app,
    }),
    probes: stores.probes,
    webDist,
    ...(logStream === undefined ? {} : { logStream }),
    ...(noticeBounds === undefined ? {} : { noticeBounds }),
    attempts: access.attempts,
    usage: stores.usage,
    analytics: access.analytics,
    ...(metrics === undefined ? {} : { metrics }),
  });
  const logger = createServerLogger(app.log);
  instanceLog.logger = logger;

  const maintenance = startMaintenance(context, {
    app,
    logger,
    stores,
    settings,
    access,
  });
  const usageWrites = startUsageWrites(
    stores.usage,
    stores.usageIntervalMs,
    (error, last) => {
      logger.emit(usageFailureEvent(error, last), { job: 'usage' });
    },
  );
  realtime.start();
  const reminders = startReminders(context, stores, app, logger, metrics);

  app.addHook('onReady', () => stores.switched.start());
  app.addHook('onReady', () =>
    announceSetupCode(
      config.setupCode,
      () => stores.identity.hasAccount(),
      options.setupCodeOutput ?? ((line) => void process.stdout.write(line)),
    ),
  );
  app.addHook('onClose', () =>
    shutDown({
      stores,
      access,
      realtime,
      mailGate,
      maintenance,
      usageWrites,
      reminders,
    }),
  );
  return app;
}
