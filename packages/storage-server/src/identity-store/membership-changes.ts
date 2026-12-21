import { OperationalError } from '@tidynotebook/core';
import type pg from 'pg';
import { withWorkspaceLockAllowance } from '../pool.ts';
import { assertUuid } from './stored-values.ts';

/** Takes the advisory lock that every write of one workspace shares. */
export async function lockWorkspace(
  client: pg.PoolClient,
  workspaceId: string,
): Promise<void> {
  assertUuid(workspaceId, 'the workspace');
  await withWorkspaceLockAllowance(client, () =>
    client.query('select pg_advisory_xact_lock(hashtext($1::text)::bigint)', [
      workspaceId,
    ]),
  );
}

/** Appends one incremental membership record under the workspace lock. */
export async function writeMembershipChange(
  client: pg.PoolClient,
  workspaceId: string,
  input: { readonly accountId: string; readonly removed: boolean },
): Promise<void> {
  const allocated = await client.query<{ cursor: string }>(
    'select notesapp_next_cursor($1) as cursor',
    [workspaceId],
  );
  const cursor = allocated.rows[0]?.cursor;
  if (cursor === undefined) {
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: the workspace cursor was not allocated.',
    );
  }
  await client.query(
    `insert into sync_changes
         (workspace_id, cursor, entity_kind, entity_id, deleted)
       values ($1, $2::bigint, 'membership', $3, $4)`,
    [workspaceId, cursor, input.accountId, input.removed],
  );
}
