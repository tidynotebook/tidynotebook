/**
 * The unit of work of the identity store: how one call takes a connection of
 * the pool, names its actor and takes its locks.
 */
import {
  WorkspaceInvitationsOff,
  WorkspaceMemberLimitExceeded,
  type Actor,
} from '@tidynotebook/core';
import type pg from 'pg';
import { openTransaction, type OpeningPart } from '../pool.ts';
import type { QueryRow, QueryValues, StaticQuery } from '../query-types.ts';
import {
  operational,
  postgresFailure,
  uuidLiteral,
} from '../workspace-store/errors.ts';

export type IdentityTransactions = ReturnType<typeof identityTransactions>;

/** The setting that binds a transaction to one account. */
export const actorSetting = (account: string): string =>
  `select set_config('notesapp.account_id', ${account}, true),
            set_config('notesapp.notification_services', 'on', true)`;

/** PostgreSQL refuses every write in a transaction of a read-only actor. */
export function accessOf(
  actor: Pick<Actor, 'readOnly'> | null,
): 'read' | 'write' {
  return actor?.readOnly === true ? 'read' : 'write';
}

export function identityTransactions(pool: pg.Pool) {
  async function withClient<T>(
    run: (client: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    let client: pg.PoolClient;
    try {
      client = await pool.connect();
    } catch (error) {
      throw operational(error);
    }
    try {
      return await run(client);
    } catch (error) {
      const failure = operational(error);
      throw failure.kind === 'unavailable' ? failure : error;
    } finally {
      client.release();
    }
  }

  /**
   * Runs one statement that names no account. PostgreSQL runs a statement
   * outside a transaction block as a transaction of its own, so this takes one
   * round trip and not three.
   */
  function oneStatement<Text extends StaticQuery>(
    text: Text,
    values: QueryValues<Text>,
  ): Promise<readonly QueryRow<Text>[]> {
    return withClient(
      async (client) => (await client.query(text, values)).rows,
    );
  }

  /**
   * Runs one transaction with the account identity of the actor. One message
   * opens the transaction, names the account, takes the lock of the workspace
   * that `lockedWorkspaceId` names and runs `first`, whose result goes to the
   * callback.
   */
  async function inTransaction<T>(
    accountId: string | null,
    lockedWorkspaceId: string | null,
    run: (
      client: pg.PoolClient,
      first: pg.QueryResult | undefined,
    ) => Promise<T>,
    mode: 'read' | 'write' = 'write',
    first?: string,
  ): Promise<T> {
    const parts: OpeningPart[] = [];
    if (accountId !== null)
      parts.push(actorSetting(uuidLiteral(accountId, 'the account')));
    if (lockedWorkspaceId !== null)
      parts.push({
        workspaceLock: `select pg_advisory_xact_lock(hashtext(${uuidLiteral(lockedWorkspaceId, 'the workspace')})::bigint)`,
      });
    if (first !== undefined) parts.push(first);
    return withClient(async (client) => {
      try {
        const opened = await openTransaction(
          client,
          mode === 'read'
            ? 'begin isolation level repeatable read read only'
            : 'begin',
          parts,
        );
        const value = await run(
          client,
          first === undefined ? undefined : opened.at(-1),
        );
        await client.query('commit');
        return value;
      } catch (error) {
        try {
          await client.query('rollback');
        } catch {
          // The connection is already unusable; report the first failure.
        }
        const code = postgresFailure(error)?.code;
        if (
          code === 'NA006' &&
          typeof error === 'object' &&
          error !== null &&
          'detail' in error &&
          typeof error.detail === 'string' &&
          /^\d+$/.test(error.detail)
        ) {
          const freePlaces = Number(error.detail);
          if (freePlaces <= 10000)
            throw new WorkspaceMemberLimitExceeded(freePlaces);
        }
        if (code === 'NA005') throw new WorkspaceInvitationsOff();
        throw error;
      }
    });
  }

  /**
   * Runs one transaction of an operator command.
   *
   * The transaction sets no account and sets the operator setting, which the
   * operator functions read. See `notesapp_is_operator` in the migrations for
   * what that guard is and is not.
   */
  function asOperator<T>(
    run: (client: pg.PoolClient) => Promise<T>,
  ): Promise<T> {
    return inTransaction(null, null, async (client) => {
      await client.query("select set_config('notesapp.operator', 'on', true)");
      return run(client);
    });
  }

  return { withClient, oneStatement, inTransaction, asOperator };
}
