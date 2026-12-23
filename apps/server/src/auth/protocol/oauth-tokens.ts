import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import type { LogEventFields } from '@tidynotebook/logging';
import {
  oauthRefreshRequest,
  oauthRepeatedRefresh,
  oauthRequestTransaction,
  oauthRestartRefresh,
  oauthStoredResourceMatches,
  revokeOAuthReplay,
  revokeOAuthToken,
  type OAuthRepeatedRefresh,
} from '@tidynotebook/storage-server';
import type { ServerConfig } from '../../config.ts';
import { createServerLogger } from '../../logging.ts';
import { attemptAddress } from '../../plugins/attempt-store.ts';
import { readProperty } from '../../values.ts';
import { authStorageFailure } from '../storage-failure.ts';
import { secretDigest } from '../publication-secrets.ts';
import { parseJson } from './json.ts';
import { oauthErrorResponse } from './oauth-answers.ts';
import { addressRefusal } from './oauth-limits.ts';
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
function presentedClient({
  webRequest,
  fields,
}: Pick<TokenRequest, 'webRequest' | 'fields'>): string | null {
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

type RepeatedRefresh = LogEventFields['oauth.refresh_repeated'];

/**
 * Answers one more use of a replaced refresh token. Only a use after somebody
 * used the new tokens shows two holders, and it ends the connection.
 */
export async function repeatRefresh(
  token: Pick<TokenRequest, 'webRequest' | 'fields'>,
  repeated: OAuthRepeatedRefresh,
  client: pg.PoolClient,
  run: () => Promise<Response>,
): Promise<{ answer: Response; outcome: RepeatedRefresh['outcome'] }> {
  if (repeated.kind === 'unreceived') {
    const answer = await oauthRestartRefresh(
      client,
      repeated,
      run,
      (value) => value.status === 200,
    );
    return { answer, outcome: answer.status === 200 ? 'restarted' : 'refused' };
  }
  const answer = await run();
  if (answer.status === 200) return { answer, outcome: 'repeated' };
  // This refusal comes after the provider authenticates the client. A wrong
  // client has the same refusal but keeps the consent.
  if (
    repeated.kind === 'reuse' &&
    (await refusedRefreshToken(answer)) &&
    presentedClient(token) === repeated.client_id
  ) {
    await revokeOAuthReplay(client, repeated);
    return { answer, outcome: 'disconnected' };
  }
  return { answer, outcome: 'refused' };
}

async function refreshToken(
  token: TokenRequest,
  digest: string,
  client: pg.PoolClient,
  report: (repeated: RepeatedRefresh) => void,
): Promise<Response> {
  const { config, options, webRequest } = token;
  const scoped = await transactionAuth(config, options, client);
  const run = () => scoped.handler(webRequest);
  const repeated = await oauthRepeatedRefresh(client, digest);
  if (repeated === null) return oauthRefreshRequest(client, digest, run);
  const { answer, outcome } = await repeatRefresh(token, repeated, client, run);
  report({
    outcome,
    ageSeconds: Math.round((Date.now() - repeated.rotated_at.getTime()) / 1000),
  });
  return answer;
}

/**
 * The key that limits a token request. Many people share the addresses of one
 * hosted agent, so a credential of a known grant counts for that grant alone.
 * Only a credential that this server does not know counts for the address.
 */
export function tokenLimitKey(
  address: string,
  pair: { readonly client_id: string; readonly user_id: string } | null,
): string {
  return pair === null
    ? `oauth-token:${attemptAddress(address)}`
    : `oauth-token-grant:${secretDigest.digest(`${pair.client_id}:${pair.user_id}`)}`;
}

/** Answers a token or revocation request in the transaction of its grant. */
export async function answerTokenRequest(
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
  let repeated: RepeatedRefresh | undefined;
  const response = await oauthRequestTransaction(
    pool,
    credential === null
      ? null
      : {
          digest: secretDigest.digest(credential.token),
          kind: credential.kind,
          ...(hint === null ? {} : { hint }),
        },
    async (pair) => {
      if (path.endsWith('/revoke'))
        return addressRefusal(config, options, 'oauth-revoke', request.ip);
      const attempt = await options.oauth?.attempts.count(
        tokenLimitKey(request.ip, pair),
        config.rateLimit.windowSeconds * 1000,
        Date.now(),
      );
      return attempt === undefined || attempt.current > config.rateLimit.max
        ? oauthErrorResponse(attempt === undefined ? 503 : 429, {
            error: 'temporarily_unavailable',
          })
        : null;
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
          (value) => {
            repeated = value;
          },
        );
      const scoped = await transactionAuth(config, options, client);
      return scoped.handler(webRequest);
    },
    (answer) => answer.status < 500,
  );
  if (repeated !== undefined)
    createServerLogger(request.log).emit('oauth.refresh_repeated', repeated);
  return response;
}
