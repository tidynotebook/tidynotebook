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
import { isOperationalError } from '@tidynotebook/core';
import type {
  Actor,
  DocumentService,
  Result,
  ReadOnlyFolder,
  Role,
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
  openTransaction,
  poolSizes,
  queryParts,
  untilNextStatement,
  type OpeningPart,
} from '../pool.ts';
import type { OpeningReads } from './context.ts';
import {
  assertUuid,
  isDatabaseUnavailable,
  operational,
  uuidLiteral,
  WorkspaceUnavailableError,
} from './errors.ts';
import { writeTurn } from './write-turns.ts';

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
  opening: OpeningReads,
) => Built;

/** The folders that apps can only read, for the check of a save. */
const foldersColumn = `,
  (select coalesce(json_agg(json_build_object(
            'path', r.path, 'movedFrom', r.moved_from) order by r.path), '[]')
     from read_only_folders r where r.workspace_id = w.id) as folders`;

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
 * Whether PostgreSQL must refuse every write of a transaction. It does so for
 * each transaction of a read-only actor, whatever the use case asks for, except
 * the one that stores the read point of a sync.
 */
export function changesNothing(
  actor: Pick<Actor, 'readOnly'>,
  options: Pick<TransactOptions, 'readOnly' | 'readPoint'>,
): boolean {
  return (
    options.readOnly === true ||
    (actor.readOnly === true && options.readPoint !== true)
  );
}

/**
 * Runs `run` inside one workspace transaction over a pooled connection.
 *
 * Uses a pool connection or borrows the caller's connection. Before running
 * the callback, one message sets the transaction modes and actor identity,
 * takes the workspace lock for writes, and confirms the workspace row is
 * visible.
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
  const endTurn =
    borrowed || options.readOnly === true ? null : await writeTurn(workspaceId);
  let client: pg.PoolClient;
  try {
    client = borrowed ? connection : await connection.connect();
  } catch (error) {
    endTurn?.();
    throw operational(error);
  }
  let discard = false;
  const execute = async (): Promise<T> => {
    const db = drizzle({ client });
    try {
      const account = uuidLiteral(actor.accountId, 'the actor account');
      const scope = uuidLiteral(workspaceId, 'the workspace');
      // A snapshot capture reads the files and the high-water cursor from
      // one stable view, so concurrent commits land after its cursor.
      const begin = [
        'begin',
        ...(options.isolation === 'repeatable-read'
          ? ['isolation level repeatable read']
          : []),
        ...(changesNothing(actor, options) ? ['read only'] : []),
      ].join(' ');
      // The feed trigger marks the hints of this transaction, and the commit
      // below sends them after it, so saves of different workspaces do not
      // wait for each other at commit.
      const parts: OpeningPart[] = [
        ...(options.workload === undefined
          ? []
          : [{ workload: options.workload }]),
        `select set_config('notesapp.account_id', ${account}, true),
                set_config('${deferHintsSetting}', 'on', true)`,
      ];
      // The workspace lock orders every write of one workspace, so the
      // commit ordered cursor cannot skip a transaction that commits late.
      // It is an advisory lock, not `SELECT ... FOR UPDATE`, because a
      // viewer holds no UPDATE right on the workspace row. A hash
      // collision between two workspaces costs extra serialization only.
      if (options.readOnly !== true)
        parts.push({
          workspaceLock: `select pg_advisory_xact_lock(hashtext(${scope})::bigint)`,
        });
      // This read starts after the lock, so a membership change that held the
      // lock before this transaction is visible here.
      parts.push(
        `select w.id, (select notesapp_member_role(m.workspace_id)
                         from memberships m
                        where m.workspace_id = w.id
                          and m.account_id = ${account}) as role${
                            options.readOnly === true ? '' : foldersColumn
                          }
           from workspaces w where w.id = ${scope}`,
      );
      let opened: readonly pg.QueryResult[];
      if (options.archiveFence) {
        await client.query(begin);
        await assertArchiveJobFence(
          client,
          actor.accountId,
          options.archiveFence,
        );
        opened = await queryParts(client, parts);
      } else {
        opened = await openTransaction(client, begin, parts);
      }
      const rows: readonly {
        readonly role: Role | null;
        readonly folders?: readonly ReadOnlyFolder[];
      }[] = opened.at(-1)?.rows ?? [];
      const seen = rows[0];
      if (seen === undefined) {
        throw new WorkspaceUnavailableError(workspaceId);
      }
      const openingRole = untilNextStatement(client, seen.role);
      const value = await run(
        build(client, db, actor, workspaceId, {
          openingRole,
          openingFolders: seen.folders,
        }),
      );
      try {
        await commitWithHints(client, {
          held: options.hint === 'held',
          sent: options.hint === 'sent' ? workspaceId : null,
        });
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
    endTurn?.();
  }
}

/**
 * How many times one repeatable-read transaction can run. Each failure means
 * that another transaction of the workspace committed, so the last of N
 * waiting transactions needs N runs. The content pool bounds N for a process.
 * Transactions that keep arriving can still use up the runs of one of them.
 */
export const serializationAttempts = poolSizes.content;

/**
 * Runs a repeatable-read transaction again after a serialization failure.
 *
 * The snapshot of such a transaction is older than its wait for the workspace
 * lock, so a row that the lock holder removed meanwhile ends it with SQLSTATE
 * 40001. PostgreSQL asks the caller to run the whole transaction again. The
 * failed run wrote nothing, and `run` opens a new transaction each time.
 */
export async function withSerializationRetry<T>(
  run: () => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (
        attempt >= serializationAttempts ||
        !isOperationalError(error) ||
        error.kind !== 'serialization'
      )
        throw error;
    }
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
