import { addAbortListener } from 'node:events';
import type pg from 'pg';
import { setTimeout as delay } from 'node:timers/promises';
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
  read(signal?: AbortSignal): AsyncGenerator<Buffer>;
  close(): Promise<void>;
};

export type ArchiveBackend = { readonly pid: number; readonly started: string };
export class ArchiveBackendUnconfirmedError extends OperationalError {
  constructor() {
    super(
      'unavailable',
      'The server could not confirm that the archive query stopped.',
    );
  }
}
const cleanupTimeoutMs = 1000;
const cursorStopGraceMs = 100;
export const taskArchiveRecoveryMs =
  databaseWorkloads.exportCursor.statementTimeoutMs + cleanupTimeoutMs;
const targetBackend =
  'from pg_stat_activity where pid = $1 and backend_start = $2::timestamptz';

export async function cancelArchiveQuery(
  connection: pg.Pool | pg.PoolClient,
  { pid, started }: ArchiveBackend,
): Promise<void> {
  // The backend start time keeps a reused PID outside the cancellation.
  await connection.query(`select pg_cancel_backend(pid) ${targetBackend}`, [
    pid,
    started,
  ]);
}

async function cancelCursor(
  pool: pg.Pool,
  backend: ArchiveBackend,
  disconnect: () => Promise<void>,
  signal: AbortSignal,
  pending?: Promise<void>,
): Promise<void> {
  const connection = await pool.connect();
  const values = [backend.pid, backend.started];
  const exists = async () =>
    (await connection.query(`select pid ${targetBackend}`, values)).rows
      .length > 0;
  const stop = () => {
    void connection.end().catch(() => undefined);
  };
  signal.addEventListener('abort', stop, { once: true });
  try {
    signal.throwIfAborted();
    await cancelArchiveQuery(connection, backend);
    // Leave time in the cleanup budget for termination if cancel has no effect.
    if (pending)
      await Promise.race([
        pending,
        delay(cursorStopGraceMs, undefined, { signal, ref: false }),
      ]);
    signal.throwIfAborted();
    await disconnect();
    signal.throwIfAborted();
    const grace = performance.now() + cursorStopGraceMs;
    while (await exists()) {
      if (performance.now() >= grace) {
        await terminateCursor(connection, backend);
        return;
      }
      await delay(20, undefined, { signal });
    }
  } finally {
    signal.removeEventListener('abort', stop);
    connection.release(signal.aborted);
  }
}

async function terminateCursor(
  connection: pg.PoolClient,
  backend: ArchiveBackend,
): Promise<void> {
  const { rows } = await connection.query<{ stopped: boolean }>(
    `select pg_terminate_backend(pid, 500) as stopped ${targetBackend}`,
    [backend.pid, backend.started],
  );
  if (rows[0]?.stopped === false) throw new ArchiveBackendUnconfirmedError();
}

async function stopCursor(
  pool: pg.Pool,
  backend: ArchiveBackend,
  disconnect: () => Promise<void>,
  pending?: Promise<void>,
): Promise<void> {
  const abort = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let closed: Promise<void> | undefined;
  const close = () => (closed ??= disconnect());
  try {
    await Promise.race([
      cancelCursor(pool, backend, close, abort.signal, pending),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          abort.abort();
          reject(abort.signal.reason);
        }, cleanupTimeoutMs).unref();
      }),
    ]);
  } catch {
    throw new ArchiveBackendUnconfirmedError();
  } finally {
    clearTimeout(timer);
    void close().catch(() => undefined);
  }
}

/** Commit freezes the cursor rows and releases their database snapshot before a download waits on its reader. */
export async function openTaskArchive(
  pool: pg.Pool,
  controlPool: pg.Pool,
  actor: Actor,
  workspaceId: string,
  signal?: AbortSignal,
): Promise<TaskArchive> {
  signal?.throwIfAborted();
  const client = await pool.connect().catch((error: unknown) => {
    throw operational(error);
  });
  let originalTimeout: ServerQueryLimits | undefined;
  let rolledBack = false;
  let backend: ArchiveBackend | undefined;
  let stopping: Promise<void> | undefined;
  let pending: Promise<void> | undefined;
  function query<Row extends pg.QueryResultRow = pg.QueryResultRow>(
    sql: string,
    values?: unknown[],
  ) {
    signal?.throwIfAborted();
    const result = client.query<Row>(sql, values);
    pending = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  const stop = (disconnect: () => Promise<void>) =>
    (stopping ??=
      backend === undefined
        ? disconnect().catch(() => undefined)
        : stopCursor(controlPool, backend, disconnect, pending));
  const cancel =
    signal &&
    addAbortListener(signal, () => {
      void stop(() => client.end()).catch(() => undefined);
    });
  try {
    signal?.throwIfAborted();
    await client.query('begin read only');
    // COMMIT materializes the cursor before it releases the transaction lock.
    const {
      rows: [lock],
    } = await client.query<{ acquired: boolean }>(
      "select pg_try_advisory_xact_lock(hashtextextended('notesapp:export:' || $1::uuid::text, 0)) as acquired",
      [workspaceId],
    );
    if (lock?.acquired !== true) {
      await client.query('rollback');
      rolledBack = true;
      throw new OperationalError(
        'unavailable',
        'A task export is already running for this workspace.',
      );
    }
    originalTimeout = await setQueryWorkload(client, 'bulkRead', false);
    await client.query("select set_config('notesapp.account_id', $1, true)", [
      actor.accountId,
    ]);
    // DECLARE can wait for relation locks, so register the backend first.
    // PostgreSQL disables statement_timeout before persisting the cursor at COMMIT.
    const activity = await query<ArchiveBackend>(
      `select pid, backend_start::text as started,
              case when current_setting('transaction_timeout', true) is not null
                   then set_config('transaction_timeout', $1, true)
                   when current_setting('client_connection_check_interval', true) is not null
                   then set_config('client_connection_check_interval', '100ms', true) end
       from pg_stat_activity where pid = pg_backend_pid()`,
      [`${String(databaseWorkloads.exportCursor.statementTimeoutMs)}ms`],
    );
    backend = activity.rows[0];
    if (backend === undefined)
      throw new Error('The export backend has no activity row.');
    await query(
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
    signal?.throwIfAborted();
    await queryWithDeadlineCleanup(client, 'commit', stop);
    await restoreQueryWorkload(client, cursorReadLimits, false);
    signal?.throwIfAborted();
  } catch (error) {
    cancel?.[Symbol.dispose]();
    try {
      await stopping;
    } finally {
      client.release(!rolledBack);
    }
    signal?.throwIfAborted();
    throw operational(error);
  }
  let closing: Promise<void> | undefined;
  async function close(): Promise<void> {
    let failed = false;
    try {
      if (signal?.aborted) {
        await stop(() => client.end());
        return;
      }
      await query('close export_tasks');
      await restoreQueryWorkload(client, originalTimeout, false);
    } catch (error) {
      failed = true;
      throw operational(error);
    } finally {
      cancel?.[Symbol.dispose]();
      try {
        await stopping;
      } finally {
        client.release(failed || stopping !== undefined);
      }
    }
  }
  return {
    async *read(signal) {
      signal?.throwIfAborted();
      await query('move absolute 0 in export_tasks').catch((error: unknown) => {
        throw operational(error);
      });
      let section = 1;
      let first = true;
      signal?.throwIfAborted();
      yield Buffer.from('{"tasks":[');
      for (;;) {
        signal?.throwIfAborted();
        const page = await query<{ section: number; value: string }>(
          'fetch forward 64 from export_tasks',
        ).catch((error: unknown) => {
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
        signal?.throwIfAborted();
        if (pieces.length) yield Buffer.from(pieces.join(''));
        if (page.rows.length < 64) break;
      }
      yield Buffer.from(section === 1 ? '],"completions":[]}\n' : ']}\n');
    },
    close() {
      return (closing ??= close());
    },
  };
}
