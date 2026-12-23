/**
 * The refusals of the OAuth routes, and the code that the request log keeps.
 *
 * An OAuth answer leaves as ready JSON text, so its code is taken here, before
 * the answer is written.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { recordedProblemCode, recordProblemCode } from '../request-log.ts';
import { readProperty } from '../values.ts';
import { classifyError, storageRetryAfterSeconds } from './problem.ts';

/**
 * The standard codes of RFC 6749, 6750, 7009, 7591 and 8707.
 *
 * OpenID Connect also has `consent_required`. It is not here, because in this
 * log that code means a person who did not accept the legal documents.
 */
const standardCodes: ReadonlySet<string> = new Set([
  'access_denied',
  'insufficient_scope',
  'invalid_client',
  'invalid_client_metadata',
  'invalid_grant',
  'invalid_redirect_uri',
  'invalid_request',
  'invalid_scope',
  'invalid_software_statement',
  'invalid_target',
  'invalid_token',
  'server_error',
  'temporarily_unavailable',
  'unapproved_software_statement',
  'unauthorized_client',
  'unsupported_grant_type',
  'unsupported_response_type',
  'unsupported_token_type',
]);

/**
 * The code of a refused OAuth answer, for the log. A value outside the list
 * can hold text of the request, so it becomes `oauth_error_other`.
 */
export function oauthProblemCode(answer: {
  readonly status: number;
  readonly body: unknown;
}): string | undefined {
  if (answer.status < 400) return undefined;
  const error = readProperty(answer.body, 'error');
  if (error === undefined) return undefined;
  return typeof error === 'string' && standardCodes.has(error)
    ? error
    : 'oauth_error_other';
}

/** Gives the log the code of one answer of an OAuth route. */
export function recordOAuthRefusal(
  request: FastifyRequest,
  answer: { readonly status: number; readonly body: unknown },
): void {
  const code = oauthProblemCode(answer);
  if (code !== undefined) recordProblemCode(request, code);
}

/** Answers a request that failed before or outside the OAuth provider. */
export function answerOAuthFailure(
  error: unknown,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  const classified = classifyError(error);
  const status = classified.status === 423 ? 403 : classified.status;
  if (classified.code === 'storage_unavailable')
    reply.header('retry-after', storageRetryAfterSeconds);
  const body = {
    error:
      classified.code === 'storage_unavailable'
        ? 'temporarily_unavailable'
        : status >= 500
          ? 'server_error'
          : status === 403
            ? 'access_denied'
            : 'invalid_request',
  };
  // The answer of a gate, such as `host_not_allowed`, does not match the OAuth
  // contract and arrives here as a server error. Its own code is the cause.
  if (recordedProblemCode(request) === undefined)
    recordOAuthRefusal(request, { status, body });
  void reply
    .status(status)
    .header('content-type', 'application/json')
    .header('cache-control', 'no-store')
    .header('pragma', 'no-cache')
    .send(JSON.stringify(body));
}
