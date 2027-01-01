import type { FastifyRequest } from 'fastify';
import { isOperationalError } from '@tidynotebook/core';
import { faultCode } from '@tidynotebook/logging/sentry';
import {
  isDatabaseTimeout,
  isOAuthGrantLimit,
} from '@tidynotebook/storage-server';
import { requestLogContext } from '../../log-context.ts';
import { createServerLogger } from '../../logging.ts';
import { storageRetryAfterSeconds } from '../../plugins/problem.ts';
import type { ProtocolResult } from '../../plugins/register.ts';
import { readProperty } from '../../values.ts';
import { oauthMetadataPath } from '../better-auth.ts';
import { authStorageFailure } from '../storage-failure.ts';
import type { LibraryAnswer } from './answers.ts';
import { parseJson } from './json.ts';

/** A content-free OAuth refusal. A credential never enters its text. */
export function oauthFailure(error: string, status = 400): ProtocolResult {
  const headers: [string, string][] = [
    ['cache-control', 'no-store'],
    ['pragma', 'no-cache'],
  ];
  if (status === 503 && error === 'temporarily_unavailable')
    headers.push(['retry-after', storageRetryAfterSeconds]);
  return {
    status,
    mediaType: 'application/json',
    headers,
    cookies: [],
    body: { error },
    bytes: null,
  };
}

/** An OAuth refusal inside a transaction, before the provider answers. */
export function oauthErrorResponse(
  status: number,
  body: { readonly error: string; readonly error_description?: string },
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * Translates an answer of the OAuth provider, or `null` for an answer that
 * has no OAuth form.
 */
export function oauthAnswer(
  path: string,
  { status, mediaType, headers, bodyHeaders, cookies, text }: LibraryAnswer,
): ProtocolResult | null {
  if (path.endsWith('/revoke') && status === 200)
    return {
      status: 200,
      mediaType: '',
      headers,
      cookies,
      body: undefined,
      bytes: null,
    };
  if (path === oauthMetadataPath || mediaType !== 'application/json')
    return null;
  const refused = (error: string, refusedStatus = 400): ProtocolResult => ({
    ...oauthFailure(error, refusedStatus),
    headers: bodyHeaders,
    cookies,
  });
  if (status === 429) return refused('temporarily_unavailable', 429);
  const parsed = parseJson(text);
  if (!parsed.ok) throw new Error('The OAuth provider returned invalid JSON.');
  if (
    status >= 400 &&
    parsed.value !== null &&
    typeof parsed.value === 'object'
  ) {
    const error = readProperty(parsed.value, 'error');
    // The provider signature refusal is private. RFC 6749 calls it invalid_request.
    if (path.endsWith('/consent') && error === 'invalid_signature')
      return refused('invalid_request');
    if (typeof error !== 'string')
      return refused(
        status >= 500
          ? 'server_error'
          : status === 401 || status === 403
            ? 'access_denied'
            : 'invalid_request',
        status,
      );
    if (
      path.endsWith('/token') &&
      status === 400 &&
      error === 'invalid_grant' &&
      readProperty(parsed.value, 'error_description') ===
        'code verification failed'
    )
      return refused('invalid_grant');
  }
  return {
    status,
    mediaType: 'application/json',
    headers: bodyHeaders,
    cookies,
    body: parsed.value,
    bytes: null,
  };
}

/** Reports the failure behind a finished answer. An outage must last first. */
export type FailureReport = (
  request: FastifyRequest,
  failure: unknown,
  outage: boolean,
) => void;

/**
 * PostgreSQL refuses a text that holds a NUL (22021, 22P05). Only a client
 * sends one, so it is no fault of the server.
 */
const refusedTexts: ReadonlySet<unknown> = new Set(['22021', '22P05']);

/** The answer to an OAuth request that failed, with one log record. */
export function oauthRequestFailure(
  request: FastifyRequest,
  path: string,
  error: unknown,
  report: FailureReport,
): ProtocolResult {
  if (isOAuthGrantLimit(error))
    return {
      ...oauthFailure('invalid_request'),
      body: {
        error: 'invalid_request',
        error_description: 'oauth_grant_limit',
      },
    };
  const failure = authStorageFailure(error);
  if (path === oauthMetadataPath) throw failure ?? error;
  const unavailable = failure !== undefined;
  const timedOut =
    isDatabaseTimeout(error) ||
    (isOperationalError(error) && error.kind === 'timeout');
  if (!refusedTexts.has(faultCode(error)?.code))
    report(request, failure ?? error, unavailable || timedOut);
  createServerLogger(request.log)
    .bind({
      operationId: request.routeOptions.config.operationId ?? 'oauth2Authorize',
      ...requestLogContext(request),
    })
    .emit('http.request.failed', {
      errorName: timedOut
        ? 'timeout'
        : unavailable
          ? 'unavailable'
          : isOperationalError(error)
            ? error.kind
            : 'unexpected',
    });
  return unavailable || timedOut
    ? oauthFailure('temporarily_unavailable', 503)
    : oauthFailure('server_error', 500);
}
