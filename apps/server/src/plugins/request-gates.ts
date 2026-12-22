/**
 * The checks that decide whether this deployment answers a request at all:
 * the edge gate, the Host allowlist and the published origin. Each one runs
 * before every handler, and the order of registration is the order of the
 * checks.
 */
import type { Logger } from '@tidynotebook/logging';
import type { FastifyInstance } from 'fastify';
import { inToolDelegation } from '../auth/actor.ts';
import type { ServerConfig } from '../config.ts';
import {
  createEdgeGate,
  edgeProofHeader,
  removeEdgeProof,
} from '../edge-gate.ts';
import { markUntrusted } from '../edge-trust.ts';
import type { Metrics } from '../metrics.ts';
import {
  attachOperatorListener,
  onOperatorListener,
} from '../operator-listener.ts';
import {
  publishedOrigin,
  roleOfHost,
  servedHostNames,
} from '../served-origins.ts';
import { telemetry } from '../telemetry.ts';
import { answersAnyHost, gateOperation, hostName } from './host.ts';
import { headerBounds } from './instance.ts';
import { problemOf, refuseRequest, unknownAddress } from './problem-answer.ts';
import { problemMediaType } from './problem.ts';
import { publishedOriginDecision } from './published-origin.ts';

/** Refuses a request that skipped the edge. See `../edge-gate.ts`. */
export function checkEdge(
  app: FastifyInstance,
  config: ServerConfig,
  logger: Logger,
  metrics?: Metrics,
): void {
  const gate = config.edgeGate;
  if (config.operatorListen !== null)
    attachOperatorListener(app, {
      ...config.operatorListen,
      ...headerBounds(config.limits),
      requestTimeout: config.limits.requestTimeoutMs,
      metrics,
    });
  if (gate.proof === null && !gate.operatorListener) return;
  const decide = createEdgeGate(gate);
  app.addHook('onRequest', async (request, reply) => {
    const listener = onOperatorListener(request.raw) ? 'operator' : 'public';
    const decision = decide({
      listener,
      proof: request.headers[edgeProofHeader],
      operation: gateOperation(request.routeOptions.config.operationId),
      delegated: inToolDelegation(),
    });
    removeEdgeProof(request.headers, request.raw);
    telemetry().forgetRequestHeader(edgeProofHeader);
    if (!decision.trusted) markUntrusted(request.raw);
    if (decision.action === 'pass') return;
    if (decision.action === 'hide') {
      reply.callNotFound();
      return reply;
    }
    logger.emit('edge.proof_refused', {
      listener,
      route: request.routeOptions.url ?? 'unmatched',
    });
    await refuseRequest(request, reply, {
      code: 'edge_proof_required',
      detail: 'This deployment answers only through its configured edge.',
    });
  });
}

/**
 * Rejects a request that names a Host this deployment does not serve.
 *
 * This blocks cache poisoning and absolute URL rewriting through a forged
 * Host header. The list is the host name of each served origin, because a
 * Host header carries no scheme. The origin itself is checked by the cookie
 * write check and by the identity routes, which both read the same served
 * origin list. An operation that a caller outside the served origins asks
 * for, such as a probe of the platform, answers any host, and
 * `answersAnyHost` is the one rule that names it (records 0190 and 0199).
 */
export function checkHost(app: FastifyInstance, config: ServerConfig): void {
  const servedHosts = servedHostNames(config.servedOrigins);
  app.addHook('onRequest', async (request, reply) => {
    if (servedHosts.includes(hostName(request.headers.host))) return;
    if (answersAnyHost(request.routeOptions.config.operationId)) return;
    await refuseRequest(request, reply, {
      code: 'host_not_allowed',
      detail: 'This deployment does not serve the requested Host.',
    });
  });
}

/**
 * Keeps the published origin apart from the application origin.
 *
 * The published origin serves the reader path and nothing else, and the
 * application origin sends a reader address there (record 0118). A request
 * that the published origin does not serve gets the not-found answer of any
 * other unknown address, so the origin names no operation of the product.
 */
export function separatePublishedOrigin(
  app: FastifyInstance,
  config: ServerConfig,
): void {
  const published = publishedOrigin(config.servedOrigins);
  if (published === null) return;
  app.addHook('onRequest', async (request, reply) => {
    const decision = publishedOriginDecision(
      roleOfHost(config.servedOrigins, hostName(request.headers.host)),
      published,
      {
        operationId: request.routeOptions.config.operationId,
        method: request.method,
        url: request.url,
      },
    );
    if (decision.kind === 'serve') return;
    if (decision.kind === 'redirect') {
      await reply.redirect(decision.location, 307);
      return;
    }
    // The operation of this address does not exist on the published origin,
    // so its contract does not apply. The answer is the not-found answer of
    // an unknown address, serialized here so that no route schema reads it.
    await reply
      .status(unknownAddress.status)
      .header('content-type', `${problemMediaType}; charset=utf-8`)
      .send(JSON.stringify(problemOf(request, unknownAddress)));
  });
  // No answer of the published origin sets a cookie, whatever wrote it.
  app.addHook('onSend', async (request, reply) => {
    if (
      roleOfHost(config.servedOrigins, hostName(request.headers.host)) ===
      'published'
    )
      reply.removeHeader('set-cookie');
  });
}
