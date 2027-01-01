/**
 * The HTTP application.
 *
 * `createAppWithHandlers` builds a Fastify instance that serves exactly the
 * operations in the contract. It adds the checks that every request passes
 * through: a request id, the edge gate, the Host allowlist, the configured
 * body limit, contract request validation, contract response validation, and
 * problem details for every failure. The order of the calls is the order in
 * which the hooks run.
 */
import { findChannel } from '@tidynotebook/api-contract';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { analyticsOperationObserver } from './analytics/observer.ts';
import type { AppOptions } from './app-options.ts';
import type { ServerConfig } from './config.ts';
import { attachLogContext, setProcessLogContext } from './log-context.ts';
import { createServerLogger } from './logging.ts';
import { createMcpProtocol } from './mcp/protocol.ts';
import { defaultNoticeBounds, type NoticeBounds } from './notices/bounds.ts';
import { liveBounds } from './notices/live-bounds.ts';
import { AttemptCounters, attemptStoreFor } from './plugins/attempt-store.ts';
import { answerFailures } from './plugins/error-handler.ts';
import { createInstance } from './plugins/instance.ts';
import { reportImageChecks } from './plugins/image-check.ts';
import { recordLargeDocuments } from './plugins/large-documents.ts';
import { runNoteParser } from './plugins/note-parser.ts';
import { recordPoolFaults } from './plugins/pool-records.ts';
import {
  registerOperations,
  type ProtocolAdapter,
} from './plugins/register.ts';
import {
  checkEdge,
  checkHost,
  separatePublishedOrigin,
} from './plugins/request-gates.ts';
import { baseSecurityHeaders } from './plugins/security-headers.ts';
import { keepNoAnswers } from './plugins/stored-answers.ts';
import {
  answerOtherAddresses,
  readWebApplication,
} from './plugins/web-application.ts';
import { registerWebSocket } from './plugins/websocket.ts';
import { attachRequestLogging } from './request-log.ts';
import {
  createSyncNoticesProtocol,
  syncNoticesProtocol,
} from './routes/sync-notices.ts';
import { countAnswer } from './usage/boundary.ts';
import { gateMonthlyUsage, limitHostedUploads } from './usage/gates.ts';

/** Builds the application with an explicit handler map. */
export async function createAppWithHandlers(
  config: ServerConfig,
  options: AppOptions,
): Promise<FastifyInstance> {
  // The shell is read before the instance exists, so a build that refuses
  // the start leaves no listener and no timer behind.
  const web = readWebApplication(config, options.webDist);
  const app = createInstance(config, options.logStream);
  // The children of the shipped store hold a counter each, so two routes of
  // one attempt group counted apart although the key of an attempt already
  // names the group. This store shares one counter map with every child, so a
  // group is one bucket. See `./attempt-store.ts`.
  await app.register(rateLimit, {
    global: false,
    store: attemptStoreFor(options.attempts ?? new AttemptCounters()),
  });
  const logger = createServerLogger(app.log);

  setProcessLogContext({
    release: config.hostedPlanWriterIdentity.buildCommit ?? undefined,
  });
  attachLogContext(app);
  attachRequestLogging(app, options.metrics);
  recordPoolFaults(app, logger);
  runNoteParser(app, logger);
  recordLargeDocuments(app, logger);
  reportImageChecks(app, logger);
  writeCommonHeaders(app, config);
  keepNoAnswers(app);

  // The edge gate runs before the Host check, so a request that skipped the
  // edge learns nothing about the served hosts.
  checkEdge(app, config, logger, options.metrics);
  checkHost(app, config);
  separatePublishedOrigin(app, config);
  answerOtherAddresses(app, web);
  answerFailures(app, logger);

  const protocols = servedProtocols(app, config, options);
  await openStreams(app, protocols, options.noticeBounds);

  // The gate runs before a handler, and the last hook of each route counts
  // the bytes that leave.
  const { usage, attempts, analytics } = options;
  const hosted = config.accounts.planLimits != null;
  if (usage !== undefined) gateMonthlyUsage(app, usage, hosted);
  if (hosted && attempts !== undefined) limitHostedUploads(app, attempts);
  registerOperations(
    app,
    options.handlers,
    options.identity,
    protocols,
    config.rateLimit,
    config.limits,
    usage === undefined ? undefined : countAnswer(usage, hosted),
    config.mcpOrigin !== null,
    analytics === undefined ? undefined : analyticsOperationObserver(analytics),
  );
  return app;
}

/**
 * One hook writes the security headers of every answer, including the ones
 * that the not-found handler, the error handler and a protocol adapter
 * produce. A route that needs a different content policy, such as an HTML
 * document, replaces that one header on its own reply.
 */
function writeCommonHeaders(app: FastifyInstance, config: ServerConfig): void {
  const securityHeaders = baseSecurityHeaders(config.origin);
  app.addHook('onRequest', async (_request, reply) => {
    for (const [name, value] of securityHeaders) reply.header(name, value);
  });
  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });
}

/**
 * The protocols of the caller, with a refusing adapter for each one it left
 * out.
 *
 * The notice stream belongs to this server, not to a composition choice, so
 * every application serves its upgrade address. A composition with a gateway
 * supplies its own adapter, and every other one refuses the stream.
 */
function servedProtocols(
  app: FastifyInstance,
  config: ServerConfig,
  options: AppOptions,
): readonly ProtocolAdapter[] {
  const protocols = [...(options.protocols ?? [])];
  if (!protocols.some((entry) => entry.protocol === syncNoticesProtocol))
    protocols.push(createSyncNoticesProtocol());
  if (!protocols.some((entry) => entry.protocol === 'mcp'))
    protocols.push(
      createMcpProtocol({
        config,
        app: () => app,
        attempts: options.attempts ?? new AttemptCounters(),
        identity: { oauthTokenIdentity: () => Promise.resolve(null) },
      }),
    );
  return protocols;
}

async function openStreams(
  app: FastifyInstance,
  protocols: readonly ProtocolAdapter[],
  bounds: Partial<NoticeBounds> | undefined,
): Promise<void> {
  const { maxFrameBytes } = {
    ...defaultNoticeBounds,
    maxFrameBytes: liveBounds.frameBytes,
    ...bounds,
  };
  await registerWebSocket(app, {
    maxFrameBytes,
    subprotocols: [findChannel('syncNotices')?.subprotocol ?? ''].filter(
      (name) => name !== '',
    ),
    // Each stream gets its stop message before the server closes.
    preClose: async () => {
      await Promise.all(
        protocols.map(
          (adapter) => adapter.socket?.drain() ?? Promise.resolve(),
        ),
      );
    },
  });
}
