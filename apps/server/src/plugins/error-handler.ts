/** The one answer of a request that failed, and the record of its fault. */
import { findOperation } from '@tidynotebook/api-contract';
import type { Logger } from '@tidynotebook/logging';
import { createOutageWatch } from '@tidynotebook/logging/sentry';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requestLogContext } from '../log-context.ts';
import { errorName } from '../logging.ts';
import { routeTemplate } from '../request-log.ts';
import { telemetry } from '../telemetry.ts';
import { ImageCheckBusyError, TaskReturnsBusyError } from './busy.ts';
import { contractStatus, sendProblem } from './problem-answer.ts';
import { classifyError, storageRetryAfterSeconds } from './problem.ts';
import { answerProtocolError } from './register.ts';

/** The challenge of an operation that takes a personal API key, or `null`. */
function keyChallenge(request: FastifyRequest, status: number): string | null {
  const id = request.routeOptions.config.operationId;
  if (
    status !== 401 ||
    id === undefined ||
    findOperation(id)?.security.some(
      (requirement) => 'personalApiKey' in requirement,
    ) !== true
  )
    return null;
  return request.headers.authorization === undefined
    ? 'Bearer realm="tidy notebook"'
    : 'Bearer realm="tidy notebook", error="invalid_token"';
}

export function answerFailures(
  app: FastifyInstance,
  logger: Logger,
  now: () => number = Date.now,
): void {
  const outage = createOutageWatch();
  app.setErrorHandler(async (error, request, reply) => {
    const { status: thrown, ...classified } = classifyError(error);
    const status = contractStatus(
      request.routeOptions.config.operationId,
      thrown,
    );
    const declared = status === thrown;
    const code = declared ? classified.code : 'internal_error';
    const challenge = keyChallenge(request, status);
    if (challenge !== null) reply.header('www-authenticate', challenge);
    // `setErrorHandler` replaces Fastify's own error logging, so a fault that
    // the client never sees in detail would otherwise leave no trace at all.
    // Record server faults and storage outages under the caller's request id.
    const isReturn = error instanceof TaskReturnsBusyError;
    // Too much work is no fault that an operator can repair.
    const isBusy = isReturn || error instanceof ImageCheckBusyError;
    if (
      !isBusy &&
      (code === 'internal_error' || code === 'storage_unavailable')
    ) {
      // One outage of the database fails many requests, and most end soon. The
      // record below and the pool metrics hold each failure.
      if (code !== 'storage_unavailable' || outage.failed(now()))
        telemetry().reportFault(error, requestLogContext(request), {
          method: request.method,
          route: routeTemplate(request),
        });
      logger.bind(requestLogContext(request)).emit('http.request.failed', {
        errorName: errorName(error),
      });
    }
    if (code === 'storage_unavailable')
      reply.header(
        'retry-after',
        isReturn
          ? TaskReturnsBusyError.retryAfterSeconds
          : storageRetryAfterSeconds,
      );
    if (await answerProtocolError(request, reply, status)) return;
    await sendProblem(
      request,
      reply,
      declared
        ? { ...classified, status }
        : {
            code,
            status,
            detail: 'The service failed to complete the request.',
          },
    );
  });
}
