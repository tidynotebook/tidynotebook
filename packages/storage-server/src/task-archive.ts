import type pg from 'pg';
import { setTimeout } from 'node:timers/promises';
import { OperationalError, type Actor } from '@notesapp/core';
import {
  databaseWorkloads,
  type ServerQueryLimits,
} from './database-workloads.ts';
import {
  queryWithDeadlineCleanup,
  restoreQueryWorkload,
  setQueryWorkload,
} from './pool.ts';
import { operational } from './workspace-store/errors.ts';
import {
  taskProjection,
  completionProjection,
} from './workspace-store/task-projections.ts';

export type TaskArchive = {
  read(): AsyncGenerator<Buffer>;
  close(): Promise<void>;
};

type Backend = { readonly pid: number; readonly started: string };

async function stopCursor(
  pool: pg.Pool,
  backend: Backend,
  disconnect: () => Promise<void>,
): Promise<void> {
  const connection = await pool.connect();
  const target =
    'from pg_stat_activity where pid = $1 and backend_start = $2::timestamptz';
  const values = [backend.pid, backend.started];
  const exists = async () =>
    (await connection.query(`select pid ${target}`, values)).rows.length > 0;
  try {
    // An export and its cancellation use separate sessions of the same role.
    // The backend start time keeps a reused PID outside the cancellation.
    await connection.query(`select pg_cancel_backend(pid) ${target}`, values);
    await disconnect();
    const grace = performance.now() + 100;
    while (await exists()) {
      if (performance.now() >= grace) {
        await connection.query(
          `select pg_terminate_backend(pid, 500) ${target}`,
          values,
        );
        if (await exists())
          throw new Error('The export backend is still running.');
        return;
      }
      await setTimeout(20);
    }
  } finally {
    connection.release();
  }
}

/** Commit freezes the cursor rows and releases their database snapshot before a download waits on its reader. */
export async function openTaskArchive(
  pool: pg.Pool,
  controlPool: pg.Pool,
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
    // PostgreSQL disables statement_timeout before persisting a held cursor at COMMIT.
    const {
      rows: [backend],
    } = await client.query<Backend>(
      `select pid, backend_start::text as started,
              case when current_setting('transaction_timeout', true) is not null
                   then set_config('transaction_timeout', $1, true)
                   when current_setting('client_connection_check_interval', true) is not null
                   then set_config('client_connection_check_interval', '100ms', true) end
       from pg_stat_activity where pid = pg_backend_pid()`,
      [`${String(databaseWorkloads.exportCursor.statementTimeoutMs)}ms`],
    );
    if (backend === undefined)
      throw new Error('The export backend has no activity row.');
    await queryWithDeadlineCleanup(client, 'commit', async (disconnect) => {
      try {
        await stopCursor(controlPool, backend, disconnect);
      } catch {
        // A retry is safe only after PostgreSQL confirms the old session is gone.
        throw new OperationalError(
          'unexpected',
          'The export backend could not be cleared.',
        );
      }
    });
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
