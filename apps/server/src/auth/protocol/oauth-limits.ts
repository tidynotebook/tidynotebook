/** The limits of the OAuth routes that count by the address of the caller. */
import type { ServerConfig } from '../../config.ts';
import { attemptAddress } from '../../plugins/attempt-store.ts';
import type { AuthOptions } from '../better-auth.ts';
import { oauthErrorResponse } from './oauth-answers.ts';

type LimitedRoute = 'oauth-client' | 'oauth-consent' | 'oauth-revoke';

/** Counts one request of an address. `uncounted` means that no counter is there. */
export async function addressAttempt(
  config: ServerConfig,
  options: AuthOptions,
  route: LimitedRoute,
  address: string,
): Promise<'allowed' | 'refused' | 'uncounted'> {
  const attempt = await options.oauth?.attempts.count(
    `${route}:${attemptAddress(address)}`,
    config.rateLimit.windowSeconds * 1000,
    Date.now(),
  );
  if (attempt === undefined) return 'uncounted';
  return attempt.current > config.rateLimit.max ? 'refused' : 'allowed';
}

/**
 * Counts a request that then runs the library in a transaction, and answers
 * its refusal, or `null`. It runs before the transaction, so it holds no
 * connection of it, and a rollback does not remove the count.
 */
export async function addressRefusal(
  config: ServerConfig,
  options: AuthOptions,
  route: Exclude<LimitedRoute, 'oauth-client'>,
  address: string,
): Promise<Response | null> {
  const attempt = await addressAttempt(config, options, route, address);
  return attempt === 'allowed'
    ? null
    : oauthErrorResponse(attempt === 'refused' ? 429 : 503, {
        error: 'temporarily_unavailable',
      });
}
