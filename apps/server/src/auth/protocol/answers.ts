import { Buffer } from 'node:buffer';
import type { FastifyRequest } from 'fastify';
import type { ProblemCode } from '../../plugins/problem.ts';
import {
  createProblem,
  problemMediaType,
  storageRetryAfterSeconds,
} from '../../plugins/problem.ts';
import type { ProtocolResult } from '../../plugins/register.ts';
import {
  accountUnavailableCode,
  breachedPasswordCode,
  oauthMetadataPath,
} from '../better-auth.ts';
import {
  storageUnavailableCode,
  storageUnavailableMessage,
} from '../storage-failure.ts';
import {
  isProviderRefusal,
  providerLinkRefusalCode,
  providerRefusalProblems,
} from '../google.ts';
import { parseJson } from './json.ts';

/** Header names that Fastify sets itself when the reply is written. */
const droppedResponseHeaders = new Set(['content-length', 'content-encoding']);

/** One answer of the protocol library, read to its end. */
export type LibraryAnswer = {
  readonly status: number;
  readonly mediaType: string | undefined;
  readonly headers: readonly [string, string][];
  /** The headers of an answer that gets a new body, with no content type. */
  readonly bodyHeaders: readonly [string, string][];
  readonly cookies: readonly string[];
  readonly text: string;
};

export async function readLibraryAnswer(
  response: Response,
): Promise<LibraryAnswer> {
  const headers = [...response.headers].filter(
    ([name]) =>
      name.toLowerCase() !== 'set-cookie' &&
      !droppedResponseHeaders.has(name.toLowerCase()),
  );
  return {
    status: response.status,
    mediaType: (response.headers.get('content-type') ?? '')
      .split(';')[0]
      ?.trim()
      .toLowerCase(),
    headers,
    bodyHeaders: headers.filter(
      ([name]) => name.toLowerCase() !== 'content-type',
    ),
    cookies: response.headers.getSetCookie(),
    text: await response.text(),
  };
}

/**
 * The stable application error code of a refused protocol request.
 *
 * Better Auth answers a failure with its own JSON body. Other identity routes answer
 * RFC 9457 problem details, so the status becomes one of the
 * documented codes and the library's message is dropped: it can name an
 * address, and no failure answer should confirm that one exists.
 */
export function authProblemCode(
  status: number,
  libraryCode: string | null = null,
): ProblemCode {
  // The one refusal of the library whose cause the person can act on: the new
  // password is in a list of leaked passwords (record 0116).
  if (libraryCode === breachedPasswordCode) return 'password_breached';
  // Two refusals of a sign-in that come after the password matched, so the
  // person who reads them already holds the password. Each one names what the
  // person can do: open the link of the sign-up, or ask an administrator.
  if (libraryCode === 'EMAIL_NOT_VERIFIED') return 'address_unverified';
  if (libraryCode === accountUnavailableCode) return 'account_unavailable';
  // The refusals of a sign-in with the Google account button. The redirect
  // flow carries the same codes to the sign-in page in its address.
  if (libraryCode !== null && isProviderRefusal(libraryCode))
    return providerRefusalProblems[libraryCode];
  if (libraryCode === providerLinkRefusalCode)
    return 'provider_account_not_linked';
  if (status === 503 && libraryCode === storageUnavailableCode)
    return 'storage_unavailable';
  if (libraryCode === 'invalid_signature') return 'oauth_request_invalid';
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 413) return 'payload_too_large';
  if (status === 415) return 'unsupported_media_type';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'internal_error';
  return 'invalid_request';
}

/**
 * Removes the session token from an answer of the protocol library.
 *
 * Better Auth returns the raw session token in two places: at the top level of
 * a sign-in answer, and inside the session object of a get-session answer. The
 * browser already holds that value in an HttpOnly cookie, so handing the same
 * secret to page script would only widen where it can leak. The adapter
 * applies this to every JSON answer of every auth route, so a library release
 * that adds a token to one more answer cannot widen the surface. The contract
 * declares both answers without a token, and this is what makes that
 * declaration true.
 */
export function withoutSessionToken(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return value;
  const record: Record<string, unknown> = Object.fromEntries(
    Object.entries(value).filter(([name]) => name !== 'token'),
  );
  const session = record.session;
  if (session === null || typeof session !== 'object' || Array.isArray(session))
    return record;
  const stripped: Record<string, unknown> = Object.fromEntries(
    Object.entries(session).filter(([name]) => name !== 'token'),
  );
  return { ...record, session: stripped };
}

/** The `code` member of a refusal of the library, or `null`. */
function libraryCodeOf(text: string): string | null {
  const refusal = parseJson(text);
  if (
    !refusal.ok ||
    refusal.value === null ||
    typeof refusal.value !== 'object'
  )
    return null;
  const fields: Record<string, unknown> = Object.fromEntries(
    Object.entries(refusal.value),
  );
  if (typeof fields.code === 'string') return fields.code;
  return fields.error === 'invalid_signature' ? 'invalid_signature' : null;
}

/** Metadata contains only the mounted and enforced OAuth surface. */
function servedOAuthMetadata(value: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([name]) =>
          !name.startsWith('introspection_endpoint') &&
          ![
            'userinfo_endpoint',
            'jwks_uri',
            'end_session_endpoint',
            'token_endpoint_auth_signing_alg_values_supported',
            'revocation_endpoint_auth_signing_alg_values_supported',
            // A client that sees this field uses a URL client_id before DCR.
            // The OpenAI document asks for private_key_jwt, which this profile
            // refuses. URL client_ids stay accepted for existing grants.
            'client_id_metadata_document_supported',
          ].includes(name),
      )
      .map(([name, field]) => [
        name,
        name.endsWith('_auth_methods_supported') && Array.isArray(field)
          ? field.filter((method: unknown) => method !== 'private_key_jwt')
          : field,
      ]),
  );
}

function problemAnswer(
  request: FastifyRequest,
  { status, bodyHeaders, cookies, text }: LibraryAnswer,
): ProtocolResult {
  const code = authProblemCode(status, libraryCodeOf(text));
  return {
    status,
    mediaType: problemMediaType,
    headers:
      code === 'storage_unavailable'
        ? [...bodyHeaders, ['retry-after', storageRetryAfterSeconds]]
        : bodyHeaders,
    cookies,
    body: createProblem({
      code,
      status,
      detail:
        code === 'storage_unavailable'
          ? storageUnavailableMessage
          : code === 'oauth_request_invalid'
            ? 'This access request is not valid. Go back to the client and connect again.'
            : 'The authentication endpoint refused the request.',
      instance: request.url.split('?')[0] ?? request.url,
      requestId: request.id,
    }),
    bytes: null,
  };
}

/** Translates an answer of the library into the answer of this server. */
export function authAnswer(
  request: FastifyRequest,
  path: string,
  answer: LibraryAnswer,
): ProtocolResult {
  const { status, mediaType, headers, bodyHeaders, cookies, text } = answer;
  if (status >= 400) return problemAnswer(request, answer);
  if (mediaType !== 'application/json')
    // A redirect and the reference page carry no JSON, so they travel
    // unchanged.
    return {
      status,
      mediaType: mediaType ?? '',
      headers,
      cookies,
      body: undefined,
      bytes: Buffer.from(text, 'utf8'),
    };
  const parsed = parseJson(text);
  if (!parsed.ok)
    throw new Error('Tidy Notebook: the auth endpoint answered invalid JSON.');
  return {
    status,
    mediaType: 'application/json',
    headers: bodyHeaders,
    cookies,
    body:
      path === oauthMetadataPath &&
      parsed.value !== null &&
      typeof parsed.value === 'object'
        ? servedOAuthMetadata(parsed.value)
        : withoutSessionToken(parsed.value),
    bytes: null,
  };
}
