import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import type { FastifyRequest } from 'fastify';
import {
  assistantProviderOf,
  type AssistantProvider,
} from '@tidynotebook/core';
import {
  oauthConsentClientExists,
  oauthConsentFacts,
  oauthConsentTransaction,
  oauthGrantRoom,
} from '@tidynotebook/storage-server';
import type { ServerConfig } from '../../config.ts';
import type { TidyNotebookAuth } from '../better-auth.ts';
import { oauthErrorResponse } from './oauth-answers.ts';
import { oauthRequestFields } from './oauth-requests.ts';
import { transactionAuth, type OAuthAccess } from './transaction-auth.ts';

export type ConsentDecision = {
  readonly userId: string;
  readonly clientId: string;
  /** The signed query of the authorization request. */
  readonly query: string;
  readonly accepted: boolean;
};

/** The decision of a signed-in person, or `null` when no session or client is there. */
export async function consentDecision(
  auth: TidyNotebookAuth,
  request: FastifyRequest,
  webRequest: Request,
): Promise<ConsentDecision | null> {
  const fields = oauthRequestFields(request);
  const query = fields.get('oauth_query') ?? '';
  const session = await auth.api.getSession({ headers: webRequest.headers });
  const clientId = new URLSearchParams(query).get('client_id');
  if (session === null || clientId === null) return null;
  return {
    userId: session.user.id,
    clientId,
    query,
    accepted: fields.get('accept') === 'true',
  };
}

export async function answerConsent(
  config: ServerConfig,
  { pool, options }: OAuthAccess,
  { userId, clientId, query, accepted }: ConsentDecision,
  webRequest: Request,
): Promise<Response> {
  const approval: { connected: AssistantProvider | null } = { connected: null };
  const response = await oauthConsentTransaction(
    pool,
    clientId,
    userId,
    async (client) => {
      // Use the provider check before the count, then let its handler check again.
      if (!(await verifyOAuthQueryParams(query, config.authSecret)))
        return oauthErrorResponse(400, { error: 'invalid_request' });
      // The terms can change while this approval waits for the
      // lock, and the provider skips its own check for the signed
      // consent page. So the consent is read here, under the lock,
      // right before the code (record 0120).
      if (accepted && (await options.consentPending?.(userId)) === true)
        return oauthErrorResponse(403, { error: 'access_denied' });
      if (!(await oauthConsentClientExists(client, clientId)))
        return oauthErrorResponse(400, { error: 'invalid_client' });
      if (accepted) {
        if (!(await oauthGrantRoom(client, clientId, userId)))
          return oauthErrorResponse(400, {
            error: 'invalid_request',
            error_description: 'oauth_grant_limit',
          });
        const facts = await oauthConsentFacts(client, clientId, userId);
        approval.connected = facts.existing
          ? null
          : assistantProviderOf(clientId, facts.redirectUris);
      }
      const scoped = await transactionAuth(config, options, client);
      return scoped.handler(webRequest);
    },
    (answer) => answer.status < 400,
  );
  if (approval.connected !== null && response.status < 400)
    options.onAssistantConnected?.(
      userId,
      approval.connected,
      webRequest.headers,
    );
  return response;
}
