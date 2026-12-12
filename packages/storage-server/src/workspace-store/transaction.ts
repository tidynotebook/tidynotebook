/**
 * The unit of work of the workspace store.
 *
 * One call to `runTransaction` opens one database transaction. It sets the
 * actor identity for that transaction only, then locks the workspace row. The
 * lock gives every write of one workspace a defined order, so the commit
 * ordered cursor cannot skip a transaction that commits late.
 *
 * `withAcceptSavepoint` runs the atomic write inside a savepoint, so an
 * expected domain failure such as a path conflict or a full workspace leaves
 * the open transaction usable and writes nothing. An infrastructure failure
 * throws `OperationalError` instead.
 */
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import type {
  Actor,
  DocumentService,
  Result,
  TransactOptions,
  WorkspaceStore,
  WorkspaceTransaction,
} from '@tidynotebook/core';
import { commitWithHints, deferHintsSetting } from '../sync-hints.ts';
import {
  ArchiveCommitUnknownError,
  assertArchiveJobFence,
} from '../archive-job-fence.ts';
import {
  isPoolQueryFailure,
  setQueryWorkload,
  withWorkspaceLockAllowance,
} from '../pool.ts';
import {
  assertUuid,
  isDatabaseUnavailable,
  operational,
  WorkspaceUnavailableError,
} from './errors.ts';

/**
 * Assembles the repositories of one context over one open transaction.
 *
 * The workspace store builds the whole `WorkspaceTransaction` with it. The
 * owner side of published links builds its own smaller set, so both units of
 * work keep the one identity, lock, and failure mapping of this file.
 */
export type TransactionBuilder<Built> = (
  client: pg.PoolClient,
  db: NodePgDatabase,
  actor: Actor,
  workspaceId: string,
) => Built;

export function workspaceStoreInTransaction(
  documents: DocumentService,
  actor: Actor,
  workspaceId: string,
  transaction: WorkspaceTransaction,
): WorkspaceStore {
  return {
    documents,
    async transact(boundActor, boundWorkspace, run) {
      if (boundActor !== actor || boundWorkspace !== workspaceId)
        throw new Error(
          'Tidy Notebook: the operation left its transaction scope.',
        );
      return run(transaction);
    },
  };
}

/**
 * Runs `run` inside one workspace transaction over a pooled connection.
 *
 * Uses a pool connection or borrows the caller's connection. Before running
 * the callback, it sets the transaction modes and actor identity, takes the
 * workspace lock for writes, and confirms the workspace row is visible.
 * The transaction commits when the callback returns and rolls back on error.
 */
export async function runTransaction<Built, T>(
  connection: pg.Pool | pg.PoolClient,
  actor: Actor,
  workspaceId: string,
  run: (tx: Built) => Promise<T>,
  options: TransactOptions,
  build: TransactionBuilder<Built>,
): Promise<T> {
  if (options.readOnly && options.archiveFence)
    throw new Error('An archive write fence requires a writable transaction.');
  assertUuid(actor.accountId, 'the actor account');
  assertUuid(workspaceId, 'the workspace');
  // A refused connection must not escape as a driver error: its message
  // repeats the host, the port, and the role of the connection URL. It is
  // also not an unexpected fault: the pool is full or the database is not
  // there, and both say that the store cannot be reached right now.
  const borrowed = 'release' in connection;
  let client: pg.PoolClient;
  try {
    client = borrowed ? connection : await connection.connect();
  } catch (error) {
    throw operational(error);
  }
  let discard = false;
  const execute = async (): Promise<T> => {
    const db = drizzle({ client });
    try {
      await client.query('begin');
      // A snapshot capture reads the files and the high-water cursor from
      // one stable view, so concurrent commits land after its cursor.
      if (options.isolation === 'repeatable-read') {
        await client.query('set transaction isolation level repeatable read');
      }
      if (options.readOnly === true) {
        await client.query('set transaction read only');
      }
      if (options.archiveFence)
        await assertArchiveJobFence(
          client,
          actor.accountId,
          options.archiveFence,
        );
      if (options.workload !== undefined)
        await setQueryWorkload(client, options.workload);
      // The feed trigger marks the hints of this transaction, and the commit
      // below sends them after it, so saves of different workspaces do not
      // wait for each other at commit (record 0144).
      if (options.readOnly === true) {
        await client.query(
          "select set_config('notesapp.account_id', $1, true), set_config($2, 'on', true)",
          [actor.accountId, deferHintsSetting],
        );
      }
      // The workspace lock orders every write of one workspace, so the
      // commit ordered cursor cannot skip a transaction that commits late.
      // It is an advisory lock, not `SELECT ... FOR UPDATE`, because a
      // viewer holds no UPDATE right on the workspace row. A hash
      // collision between two workspaces costs extra serialization only.
      if (options.readOnly !== true) {
        await withWorkspaceLockAllowance(client, () =>
          client.query(
            // The one-row materialized context runs before the lock reads its
            // row. Both settings stay transaction local, in the same order as
            // before. The visibility read below still starts after the lock.
            `with transaction_context as materialized (
             select set_config('notesapp.account_id', $1, true),
                    set_config($2, 'on', true)
           )
           select pg_advisory_xact_lock(hashtext($3::text)::bigint)
           from transaction_context`,
            [actor.accountId, deferHintsSetting, workspaceId],
          ),
        );
      }
      const seen = await client.query<{ id: string }>(
        'select id from workspaces where id = $1',
        [workspaceId],
      );
      if (seen.rowCount === 0) {
        throw new WorkspaceUnavailableError(workspaceId);
      }
      const value = await run(build(client, db, actor, workspaceId));
      try {
        await commitWithHints(client);
      } catch (error) {
        if (options.archiveFence && isDatabaseUnavailable(error)) {
          discard = true;
          throw new ArchiveCommitUnknownError();
        }
        throw error;
      }
      return value;
    } catch (error) {
      // Only a database failure becomes an infrastructure failure. A value
      // that the callback threw for its own reasons travels unchanged, so
      // a use case above this port keeps its own error type.
      const failure = isPoolQueryFailure(error) ? operational(error) : error;
      try {
        await client.query('rollback');
      } catch {
        discard = true;
      }
      throw failure;
    }
  };
  try {
    return await execute();
  } finally {
    if (!borrowed) client.release(discard);
  }
}

/**
 * Runs the atomic write inside the `notesapp_accept` savepoint.
 *
 * The write runs inside a savepoint of the open transaction, so an expected
 * domain failure rolls back only the write and leaves the transaction usable.
 * A returned failure and a failure that `onError` maps both roll back to the
 * savepoint; a success releases it. An unmapped failure becomes an
 * infrastructure failure.
 */
export async function withAcceptSavepoint<T>(
  client: pg.PoolClient,
  run: () => Promise<Result<T>>,
  onError: (error: unknown) => Result<T> | null,
): Promise<Result<T>> {
  await client.query('savepoint notesapp_accept');
  try {
    const outcome = await run();
    if (!outcome.ok) {
      await client.query('rollback to savepoint notesapp_accept');
      return outcome;
    }
    await client.query('release savepoint notesapp_accept');
    return outcome;
  } catch (error) {
    const failure = operational(error);
    try {
      await client.query('rollback to savepoint notesapp_accept');
    } catch {
      throw failure;
    }
    const mapped = onError(error);
    if (mapped !== null) return mapped;
    throw failure;
  }
}
