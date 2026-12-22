import type pg from 'pg';
import type { ServerConfig } from '../../config.ts';
import {
  authQueries,
  buildAuth,
  type AuthOptions,
  type TidyNotebookAuth,
} from '../better-auth.ts';

/** What an OAuth request needs to run in a transaction of its own. */
export type OAuthAccess = {
  readonly pool: pg.Pool;
  readonly options: AuthOptions;
};

/** An instance of the library whose writes join the transaction of `client`. */
export async function transactionAuth(
  config: ServerConfig,
  options: AuthOptions,
  client: pg.PoolClient,
): Promise<TidyNotebookAuth> {
  const auth = buildAuth(config, options, authQueries(client), new Set(), true);
  await auth.$context;
  return auth;
}
