import type pg from 'pg';
import type { Actor } from '@notesapp/core';
import {
  databaseWorkloads,
  type ServerQueryLimits,
} from './database-workloads.ts';
import { restoreQueryWorkload, setQueryWorkload } from './pool.ts';
import { operational } from './workspace-store/errors.ts';
import {
  taskProjection,
  completionProjection,
} from './workspace-store/task-projections.ts';

export type TaskArchive = {
  read(): AsyncGenerator<Buffer>;
  close(): Promise<void>;
};

/** Commit freezes the cursor rows and releases their database snapshot before a download waits on its reader. */
export async function openTaskArchive(
  pool: pg.Pool,
  actor: Actor,
  workspaceId: string,
): Promise<TaskArchive> {
  const client = await pool.connect().catch((error: unknown) => {
    throw operational(error);
  });
  let originalTimeout: ServerQueryLimits | undefined;
  try {
    originalTimeout = await setQueryWorkload(client, 'bulkRead', false);
    await client.query('begin read only');
    await client.query("select set_config('notesapp.account_id', $1, true)", [
      actor.accountId,
    ]);
    await client.query(
      `declare export_tasks scroll cursor with hold for
      select section, value from (
        select 1 as section, t.id, (${taskProjection} || jsonb_build_object('fieldRevisions',t.field_revisions))::text as value
        from public.tasks t where t.workspace_id=$1
        union all
        select 2, c.id, (${completionProjection})::text
        from public.task_completions c where c.workspace_id=$1
      ) records order by section,id`,
      [workspaceId],
    );
    const cursorReadLimits = await setQueryWorkload(client, 'exportCursor');
    // PostgreSQL disables statement_timeout before persisting a held cursor
    // at COMMIT. Older servers can detect a socket closed by our deadline.
    await client.query(
      `select case when current_setting('transaction_timeout', true) is not null
                   then set_config('transaction_timeout', $1, true)
                   when current_setting('client_connection_check_interval', true) is not null
                   then set_config('client_connection_check_interval', '100ms', true) end`,
      [`${String(databaseWorkloads.exportCursor.statementTimeoutMs)}ms`],
    );
    await client.query('commit');
    await restoreQueryWorkload(client, cursorReadLimits, false);
  } catch (error) {
    client.release(true);
    throw operational(error);
  }
  let closed = false;
  return {
    async *read() {
      await client
        .query('move absolute 0 in export_tasks')
        .catch((error: unknown) => {
          throw operational(error);
        });
      let section = 1;
      let first = true;
      yield Buffer.from('{"tasks":[');
      for (;;) {
        const page = await client
          .query<{ section: number; value: string }>(
            'fetch forward 64 from export_tasks',
          )
          .catch((error: unknown) => {
            throw operational(error);
          });
        const pieces: string[] = [];
        for (const row of page.rows) {
          if (row.section !== section) {
            pieces.push('],"completions":[');
            section = row.section;
            first = true;
          }
          if (!first) pieces.push(',');
          pieces.push(row.value);
          first = false;
        }
        if (pieces.length) yield Buffer.from(pieces.join(''));
        if (page.rows.length < 64) break;
      }
      yield Buffer.from(section === 1 ? '],"completions":[]}\n' : ']}\n');
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        await client.query('close export_tasks');
        await restoreQueryWorkload(client, originalTimeout, false);
      } catch (error) {
        client.release(true);
        throw operational(error);
      }
      client.release();
    },
  };
}
