import type { FastifyRequest } from 'fastify';
import {
  oauthClientAllowsScope,
  oauthClientRoom,
} from '@tidynotebook/storage-server';
import type { ServerConfig } from '../../config.ts';
import type { ProtocolResult } from '../../plugins/register.ts';
import {
  oauthCookieWritePaths,
  type TidyNotebookAuth,
} from '../better-auth.ts';
import { authStorageFailure } from '../storage-failure.ts';
import { authAnswer, readLibraryAnswer } from './answers.ts';
import {
  type FailureReport,
  oauthAnswer,
  oauthFailure,
  oauthRequestFailure,
} from './oauth-answers.ts';
import { answerConsent, consentDecision } from './oauth-consent.ts';
import { addressAttempt, addressRefusal } from './oauth-limits.ts';
import {
  oauthAuthorizationRequest,
  oauthRequestRefusal,
  publicOAuthRegistrationRequest,
} from './oauth-requests.ts';
import { answerTokenRequest } from './oauth-tokens.ts';
import type { OAuthAccess } from './transaction-auth.ts';

/** Bounds the clients that anyone can register, by address and by their number. */
async function registrationLimit(
  config: ServerConfig,
  { pool, options }: OAuthAccess,
  request: FastifyRequest,
): Promise<ProtocolResult | null> {
  if (
    (await addressAttempt(config, options, 'oauth-client', request.ip)) !==
    'allowed'
  )
    return oauthFailure('temporarily_unavailable', 429);
  return (await oauthClientRoom(pool))
    ? null
    : oauthFailure('temporarily_unavailable', 503);
}

/** Answers one request of an OAuth route. */
export async function handleOAuth(
  config: ServerConfig,
  auth: TidyNotebookAuth,
  before: ((request: FastifyRequest) => Promise<void>) | undefined,
  oauth: OAuthAccess | undefined,
  request: FastifyRequest,
  path: string,
  webRequest: Request,
  report: FailureReport,
): Promise<ProtocolResult> {
  // Token and revocation requests check the account in the transaction.
  if (oauthCookieWritePaths.some((known) => known === path)) {
    try {
      await before?.(request);
    } catch (error) {
      const failure = authStorageFailure(error);
      if (failure === undefined) throw error;
      report(request, failure, true);
      return oauthFailure('temporarily_unavailable', 503);
    }
  }
  const refused = oauthRequestRefusal(config, request);
  if (refused !== null) return refused;
  let response: Response;
  try {
    if (path.endsWith('/register')) {
      if (oauth === undefined)
        return oauthFailure('temporarily_unavailable', 503);
      const limited = await registrationLimit(config, oauth, request);
      if (limited !== null) return limited;
      response = await auth.handler(
        await publicOAuthRegistrationRequest(webRequest),
      );
    } else if (path.endsWith('/token') || path.endsWith('/revoke')) {
      if (oauth === undefined)
        return oauthFailure('temporarily_unavailable', 503);
      response = await answerTokenRequest(
        config,
        oauth,
        request,
        path,
        webRequest,
      );
    } else if (path.endsWith('/authorize') && config.mcpOrigin !== null) {
      response = await auth.handler(
        await oauthAuthorizationRequest(
          webRequest,
          `${config.mcpOrigin}/mcp`,
          async (clientId, scope) =>
            oauth !== undefined &&
            (await oauthClientAllowsScope(oauth.pool, clientId, scope)),
        ),
      );
    } else {
      const decision = path.endsWith('/consent')
        ? await consentDecision(auth, request, webRequest)
        : null;
      if (decision === null) response = await auth.handler(webRequest);
      else if (oauth === undefined)
        return oauthFailure('temporarily_unavailable', 503);
      else
        response =
          (await addressRefusal(
            config,
            oauth.options,
            'oauth-consent',
            request.ip,
          )) ?? (await answerConsent(config, oauth, decision, webRequest));
    }
  } catch (error) {
    return oauthRequestFailure(request, path, error, report);
  }
  const answer = await readLibraryAnswer(response);
  return oauthAnswer(path, answer) ?? authAnswer(request, path, answer);
}
