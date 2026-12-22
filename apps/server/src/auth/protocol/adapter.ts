import type { FastifyRequest } from 'fastify';
import type { ServerConfig } from '../../config.ts';
import type { ProtocolAdapter } from '../../plugins/register.ts';
import {
  authRoutes,
  betterAuthProtocol,
  oauthRoutes,
  type TidyNotebookAuth,
} from '../better-auth.ts';
import { authStorageFailure } from '../storage-failure.ts';
import { authAnswer, readLibraryAnswer } from './answers.ts';
import { handleOAuth } from './oauth.ts';
import type { OAuthAccess } from './transaction-auth.ts';
import { toWebRequest } from './web-request.ts';

/**
 * The protocol adapter that `register.ts` mounts.
 *
 * It serves exactly the routes of `authRoutes`, and startup fails when a
 * contract operation marked `better-auth` is not one of them. The answer is
 * returned rather than written, so the boundary can validate it against the
 * declared response schema first.
 */
export function createAuthProtocol(
  config: ServerConfig,
  auth: TidyNotebookAuth,
  /**
   * Runs before the library and refuses a request by throwing, for example
   * the change of a profile of a locked account (record 0201). A composition
   * with no account store leaves it out.
   */
  before?: (request: FastifyRequest) => Promise<void>,
  oauth?: OAuthAccess,
): ProtocolAdapter {
  return {
    protocol: betterAuthProtocol,
    routes: authRoutes,
    enabled: (route) =>
      (route.oauth !== true || config.mcpOrigin !== null) &&
      (route.google !== true || config.google !== null),
    handle: async (request) => {
      const path = request.url.split('?')[0] ?? '';
      const webRequest = toWebRequest(config.origin, request);
      if (oauthRoutes.some((route) => route.path === path))
        return handleOAuth(
          config,
          auth,
          before,
          oauth,
          request,
          path,
          webRequest,
        );
      let response: Response;
      // The database-backed rate limiter can fail before the route runs.
      try {
        await before?.(request);
        response = await auth.handler(webRequest);
      } catch (error) {
        throw authStorageFailure(error) ?? error;
      }
      return authAnswer(request, path, await readLibraryAnswer(response));
    },
  };
}
