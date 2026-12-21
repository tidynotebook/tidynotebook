/** The hooks that hold the operations of one application inside its limits. */
import type { UsageMeter } from '@tidynotebook/core';
import type { FastifyInstance } from 'fastify';
import { requestActor } from '../auth/actor.ts';
import type { AttemptCounter } from '../plugins/attempt-store.ts';
import { AttemptsExceededError } from '../plugins/problem.ts';
import { checkUsageGate } from './boundary.ts';

const hostedUploadsPerHour = 120;

/** The closures of a month refuse an operation before its handler runs. */
export function gateMonthlyUsage(
  app: FastifyInstance,
  usage: UsageMeter,
  separateExports: boolean,
): void {
  app.addHook('preHandler', async (request, reply) => {
    await checkUsageGate(
      usage,
      () => new Date(),
      request,
      reply,
      separateExports,
    );
  });
}

/** An account of a hosted installation starts a bounded number of uploads. */
export function limitHostedUploads(
  app: FastifyInstance,
  attempts: AttemptCounter,
): void {
  app.addHook('preHandler', async (request) => {
    const operation = request.routeOptions.config.operationId;
    if (
      operation !== 'uploadAttachment' &&
      operation !== 'startWorkspaceImport'
    )
      return;
    const accountId = requestActor(request)?.actor.accountId;
    if (accountId === undefined) return;
    const { current } = await attempts.count(
      `hosted-uploads:${accountId}`,
      3_600_000,
      Date.now(),
    );
    if (current > hostedUploadsPerHour) throw new AttemptsExceededError();
  });
}
