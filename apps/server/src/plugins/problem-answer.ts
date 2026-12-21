/** The problem answers that the gates and the fallback handlers share. */
import { findOperation, type OperationId } from '@tidynotebook/api-contract';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { problemInstance } from '../request-log.ts';
import { createProblem, problemMediaType } from './problem.ts';
import { answerProtocolError } from './register.ts';

type ProblemInput = Omit<
  Parameters<typeof createProblem>[0],
  'instance' | 'requestId'
>;

/**
 * Keeps every response inside the contract. A status that the operation does
 * not declare becomes a generic server error instead of an undocumented body.
 */
export function contractStatus(
  id: OperationId | undefined,
  status: number,
): number {
  if (id === undefined) return status;
  const operation = findOperation(id);
  const declared = (operation?.responses ?? []).some(
    (response) => response.status === status,
  );
  return declared ? status : 500;
}

/** The problem body of one request. Its address holds no secret. */
export function problemOf(request: FastifyRequest, problem: ProblemInput) {
  return createProblem({
    ...problem,
    instance: problemInstance(request.url),
    requestId: request.id,
  });
}

export async function sendProblem(
  request: FastifyRequest,
  reply: FastifyReply,
  problem: ProblemInput,
): Promise<void> {
  await reply
    .status(problem.status)
    .header('content-type', `${problemMediaType}; charset=utf-8`)
    .send(problemOf(request, problem));
}

/** The answer of an address that no operation serves. */
export const unknownAddress = {
  code: 'route_not_found',
  status: 404,
  detail: 'No operation serves this method and path.',
} as const;

/** Refuses a request before its handler, in the form of its protocol. */
export async function refuseRequest(
  request: FastifyRequest,
  reply: FastifyReply,
  refusal: Pick<ProblemInput, 'code' | 'detail'>,
): Promise<void> {
  const status = contractStatus(request.routeOptions.config.operationId, 400);
  if (await answerProtocolError(request, reply, status)) return;
  await sendProblem(request, reply, {
    code: status === 400 ? refusal.code : 'internal_error',
    status,
    detail: refusal.detail,
  });
}
