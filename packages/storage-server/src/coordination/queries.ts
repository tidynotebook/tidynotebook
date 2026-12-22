import { OperationalError } from '@tidynotebook/core';
import type pg from 'pg';
import { setQueryDeadline, withSignalClient } from '../pool.ts';
import { operational } from '../workspace-store/errors.ts';

export type ArchiveDeleteClaim = {
  readonly key: string;
  readonly owner: string;
  readonly signal: AbortSignal;
  readonly assertHeld: () => void;
};

export type ArchiveCleanupDeadline = {
  readonly signal: AbortSignal;
  readonly expiresAt: number;
  readonly claim?: ArchiveDeleteClaim;
};

/**
 * Runs one statement. With a deadline it runs in a transaction that ends in
 * time, and that holds the delete claim of the deadline when it has one.
 */
export type CoordinationQuery = <Row extends pg.QueryResultRow>(
  text: string,
  values?: unknown[],
  deadline?: ArchiveCleanupDeadline,
) => Promise<pg.QueryResult<Row>>;

export function lostArchiveDeleteClaim(): OperationalError {
  return new OperationalError(
    'unavailable',
    'The archive cleanup claim expired.',
  );
}

/** Every statement of the shared state goes through the one pool. */
export function coordinationQueries(pool: pg.Pool): CoordinationQuery {
  return async function query<Row extends pg.QueryResultRow>(
    text: string,
    values?: unknown[],
    deadline?: ArchiveCleanupDeadline,
  ): Promise<pg.QueryResult<Row>> {
    try {
      if (!deadline) return await pool.query<Row>(text, values);
      return await withSignalClient(
        pool,
        async (client) => {
          await client.query('begin');
          await setQueryDeadline(client, deadline.expiresAt);
          deadline.signal.throwIfAborted();
          if (deadline.claim) {
            const { rows } = await client.query<{ held: boolean }>(
              'select public.notesapp_hold_archive_delete_claim($1, $2) as held',
              [deadline.claim.key, deadline.claim.owner],
            );
            if (rows[0]?.held !== true) throw lostArchiveDeleteClaim();
          }
          deadline.signal.throwIfAborted();
          const result = await client.query<Row>(text, values);
          await client.query('commit');
          return result;
        },
        deadline.signal,
      );
    } catch (error) {
      throw operational(error);
    }
  };
}
