import { createRateLimitKey, getIP } from '@better-auth/core/utils/ip';
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import {
  oauthRefreshRequest,
  oauthReplayCandidate,
  oauthRequestTransaction,
  oauthStoredResourceMatches,
  revokeOAuthReplay,
  revokeOAuthToken,
} from '@tidynotebook/storage-server';
import type { ServerConfig } from '../../config.ts';
import { readProperty } from '../../values.ts';
import { authStorageFailure } from '../storage-failure.ts';
import { secretDigest } from '../publication-secrets.ts';
import { parseJson } from './json.ts';
import { oauthErrorResponse } from './oauth-answers.ts';
import {
  basicClientId,
  oauthRequestCredential,
  oauthRequestFields,
  oauthRevocationAuthenticationRequest,
  oauthRevocationAuthenticationSucceeded,
} from './oauth-requests.ts';
import { transactionAuth, type OAuthAccess } from './transaction-auth.ts';

type TokenRequest = {
  readonly config: ServerConfig;
  readonly options: OAuthAccess['options'];
  readonly webRequest: Request;
  readonly fields: URLSearchParams;
  readonly credential: ReturnType<typeof oauthRequestCredential>;
};

/** The client that a request names, after the provider authenticated it. */
function presentedClient({ webRequest, fields }: TokenRequest): string | null {
  return (
    basicClientId(webRequest.headers.get('authorization')) ??
    fields.get('client_id')
  );
}

/** Answers a revocation. The provider checks the client, and this server revokes. */
async function revokeToken(
  token: TokenRequest,
  client: pg.PoolClient,
): Promise<Response> {
  const { config, options, webRequest, fields, credential } = token;
  const scoped = await transactionAuth(config, options, client);
  // The provider authenticates against a token that has no row.
  // Only the narrow storage write below can revoke a credential.
  const authenticated = await scoped.handler(
    oauthRevocationAuthenticationRequest(webRequest, fields),
  );
  const storage = authStorageFailure(authenticated);
  if (storage !== undefined) throw storage;
  const parsed = parseJson(await authenticated.clone().text());
  const answer = parsed.ok ? parsed.value : undefined;
  if (oauthRevocationAuthenticationSucceeded(authenticated.status, answer)) {
    const authenticatedClient = presentedClient(token);
    if (authenticatedClient === null)
      throw new Error('The provider accepted no client.');
    if (credential !== null)
      await revokeOAuthToken(
        client,
        secretDigest.digest(credential.token),
        authenticatedClient,
      );
    return new Response(null, { status: 200 });
  }
  const failure = readProperty(answer, 'error');
  if (
    authenticated.status === 429 ||
    failure === 'invalid_client' ||
    failure === 'invalid_request'
  )
    return authenticated;
  throw new Error('The OAuth revocation authentication failed unexpectedly.');
}

/**
 * The provider inherits the resource when the token request omits it. Only a
 * grant bound to this MCP server may do so.
 */
async function inheritsOtherResource(
  { config, fields, credential }: TokenRequest,
  client: pg.PoolClient,
): Promise<boolean> {
  return (
    credential !== null &&
    config.mcpOrigin !== null &&
    !fields.has('resource') &&
    !(await oauthStoredResourceMatches(
      client,
      secretDigest.digest(credential.token),
      credential.kind === 'authorization_code',
      `${config.mcpOrigin}/mcp`,
    ))
  );
}

/** Whether the provider refused a refresh token that it knows as used. */
async function refusedRefreshToken(answer: Response): Promise<boolean> {
  if (answer.status !== 400) return false;
  const refusal = parseJson(await answer.clone().text());
  return (
    refusal.ok &&
    readProperty(refusal.value, 'error') === 'invalid_grant' &&
    readProperty(refusal.value, 'error_description') === 'invalid refresh token'
  );
}

async function refreshToken(
  token: TokenRequest,
  digest: string,
  client: pg.PoolClient,
): Promise<Response> {
  const { config, options, webRequest } = token;
  const scoped = await transactionAuth(config, options, client);
  const replay = await oauthReplayCandidate(client, digest);
  const answer = await oauthRefreshRequest(
    client,
    digest,
    () => scoped.handler(webRequest),
    async () => {
      // Match the provider token bucket. Its own increment is
      // rolled back with the credential writes on this path.
      const attempt = await options.oauth?.attempts.count(
        createRateLimitKey(
          getIP(webRequest, scoped.options) ?? 'no-trusted-ip',
          '/oauth2/token',
        ),
        config.rateLimit.windowSeconds * 1000,
        Date.now(),
      );
      return attempt === undefined || attempt.current > config.rateLimit.max
        ? oauthErrorResponse(attempt === undefined ? 503 : 429, {
            error: 'temporarily_unavailable',
          })
        : null;
    },
  );
  // For an unexpired consumed token, this refusal comes after the
  // provider authenticates its client. Expiry and other refusals do not revoke.
  // A wrong client has the same refusal but keeps the consent.
  if (
    replay !== null &&
    replay.expires_at.getTime() > Date.now() &&
    (await refusedRefreshToken(answer)) &&
    presentedClient(token) === replay.client_id
  )
    await revokeOAuthReplay(client, replay);
  return answer;
}

/** Answers a token or revocation request in the transaction of its grant. */
export function answerTokenRequest(
  config: ServerConfig,
  { pool, options }: OAuthAccess,
  request: FastifyRequest,
  path: string,
  webRequest: Request,
): Promise<Response> {
  const fields = oauthRequestFields(request);
  const credential = oauthRequestCredential(path, fields);
  const token = { config, options, webRequest, fields, credential };
  const hint = fields.get('token_type_hint');
  return oauthRequestTransaction(
    pool,
    credential === null
      ? null
      : {
          digest: secretDigest.digest(credential.token),
          kind: credential.kind,
          ...(hint === null ? {} : { hint }),
        },
    async (client, allowed) => {
      if (path.endsWith('/revoke')) return revokeToken(token, client);
      if (!allowed) return oauthErrorResponse(400, { error: 'invalid_grant' });
      if (await inheritsOtherResource(token, client))
        return oauthErrorResponse(400, { error: 'invalid_target' });
      if (fields.get('grant_type') === 'refresh_token' && credential !== null)
        return refreshToken(
          token,
          secretDigest.digest(credential.token),
          client,
        );
      const scoped = await transactionAuth(config, options, client);
      return scoped.handler(webRequest);
    },
    (answer) => answer.status < 500,
  );
}
