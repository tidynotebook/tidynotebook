import { addAbortListener } from 'node:events';
import type pg from 'pg';
import type { QueryRow, QueryValues, StaticQuery } from './query-types.ts';
import { setTimeout as delay } from 'node:timers/promises';
import {
  OperationalError,
  type Actor,
  type ArchiveJobFence,
} from '@tidynotebook/core';
import {
  databaseWorkloads,
  type ServerQueryLimits,
} from './database-workloads.ts';
import {
  queryWithDeadlineCleanup,
  restoreQueryWorkload,
  setQueryWorkload,
} from './pool.ts';
import {
  operational,
  WorkspaceUnavailableError,
} from './workspace-store/errors.ts';
import {
  taskProjection,
  completionProjection,
} from './workspace-store/task-projections.ts';

export type TaskArchive = {
  read(signal?: AbortSignal): AsyncGenerator<Buffer>;
  close(): Promise<void>;
};

export type ArchiveBackend = { readonly pid: number; readonly started: string };
export type TaskArchiveReservation = {
  readonly renew: () => Promise<boolean>;
  readonly release: () => Promise<void>;
};
export type StartRecovery = (
  backend: ArchiveBackend,
  reservation: TaskArchiveReservation,
) => void;

export class ArchiveBackendUnconfirmedError extends OperationalError {
  readonly recover: ((reservation: TaskArchiveReservation) => void) | undefined;

  constructor(recover?: (reservation: TaskArchiveReservation) => void) {
    super(
      'unavailable',
      'The server could not confirm that the archive query stopped.',
    );
    this.recover = recover;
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
  connection: pg.Pool | pg.PoolClient,
  backend: ArchiveBackend,
): Promise<void> {
  const values = [backend.pid, backend.started];
  await connection.query(
    `select pg_terminate_backend(pid, 500) as stopped ${targetBackend}`,
    values,
  );
  const { rows } = await connection.query(
    `select pid ${targetBackend}`,
    values,
  );
  if (rows.length > 0) throw new ArchiveBackendUnconfirmedError();
}

export function createTaskArchiveRecovery(
  pool: pg.Pool,
  reportPending?: (pending: number) => void,
  reclaimExpired = false,
): { readonly start: StartRecovery; readonly close: () => Promise<void> } {
  const controller = new AbortController();
  const { signal } = controller;
  const pending = new Set<Promise<void>>();
  let sweep: Promise<void> | undefined;
  // PostgreSQL keeps the reservation and the reader's session lock if Core stops first.
  const expiredReaders = `from public.notesapp_expired_archive_readers() reader
    join pg_stat_activity activity on activity.pid = reader.pid`;
  async function stopExpiredReaders(): Promise<void> {
    const { rows } = await pool.query<ArchiveBackend & { id: string }>(
      `select reader.id, reader.pid, activity.backend_start::text as started ${expiredReaders}
        where activity.backend_start is not null`,
    );
    for (const { id, pid, started } of rows) {
      if (signal.aborted) return;
      const target = `${expiredReaders} where reader.id = $1 and reader.pid = $2
        and activity.backend_start = $3::timestamptz`;
      const values = [id, pid, started];
      try {
        await pool.query(
          `select pg_cancel_backend(reader.pid) ${target}`,
          values,
        );
        if (signal.aborted) return;
        await pool.query(
          `select pg_terminate_backend(reader.pid, 500) ${target}`,
          values,
        );
        if (signal.aborted) return;
        // This can remove the row only after every reader releases its session lock.
        await pool.query('select public.notesapp_release_archive_job($1)', [
          id,
        ]);
      } catch {
        // PostgreSQL retains the reservation and its lock for the next pass.
      }
    }
  }
  const runSweep = () => {
    if (signal.aborted || sweep) return;
    sweep = stopExpiredReaders()
      .catch(() => undefined)
      .finally(() => {
        sweep = undefined;
      });
  };
  const sweepTimer = reclaimExpired
    ? setInterval(runSweep, 5_000).unref()
    : undefined;
  if (reclaimExpired) runSweep();

  async function recover(
    backend: ArchiveBackend,
    reservation: TaskArchiveReservation,
  ): Promise<void> {
    let retryMs = 1_000;
    let stopped = false;
    while (!signal.aborted) {
      if (!stopped) {
        await reservation.renew().catch(() => undefined);
        if (signal.aborted) return;
        stopped = await terminateCursor(pool, backend).then(
          () => true,
          () => false,
        );
      }
      if (signal.aborted) return;
      if (
        stopped &&
        (await reservation.release().then(
          () => true,
          () => false,
        ))
      )
        return;
      await delay(retryMs, undefined, { signal, ref: false }).catch(
        () => undefined,
      );
      retryMs = Math.min(retryMs * 2, 10_000);
    }
  }

  return {
    start(backend, reservation) {
      if (signal.aborted) return;
      const work = recover(backend, reservation).finally(() => {
        pending.delete(work);
        reportPending?.(pending.size);
      });
      pending.add(work);
      reportPending?.(pending.size);
    },
    async close() {
      controller.abort();
      clearInterval(sweepTimer);
      await Promise.allSettled([sweep, ...pending]);
    },
  };
}

export async function stopArchiveBackend(
  pool: pg.Pool,
  backend: ArchiveBackend,
  disconnect: () => Promise<void>,
  pending?: Promise<void>,
  recover?: StartRecovery,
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
    throw new ArchiveBackendUnconfirmedError(
      recover && ((reservation) => recover(backend, reservation)),
    );
  } finally {
    clearTimeout(timer);
    void close().catch(() => undefined);
  }
}

export async function holdArchiveRead(
  client: pg.PoolClient,
  fence: ArchiveJobFence,
  accountId: string,
): Promise<void> {
  const { rows } = await client.query(
    'select public.notesapp_hold_task_archive_job($1, $2) as held',
    [fence.id, accountId],
  );
  if (rows[0]?.held !== true) fence.lost();
}

export async function unlockArchiveRead(
  client: pg.PoolClient,
  fence: ArchiveJobFence,
): Promise<void> {
  const { rows } = await client.query(
    'select public.notesapp_unlock_task_archive_job($1) as released',
    [fence.id],
  );
  if (rows[0]?.released !== true)
    throw new Error('The export did not release its reservation lock.');
}

/** Queries that stop with the signal, and tell when each one is settled. */
function observedQuery(
  client: pg.PoolClient,
  signal: AbortSignal | undefined,
  observe: (settled: Promise<void>) => void,
) {
  function query<Text extends StaticQuery>(
    sql: Text,
    values: QueryValues<Text>,
  ): Promise<pg.QueryResult<QueryRow<Text>>>;
  function query<Row extends pg.QueryResultRow = never>(
    sql: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<Row>>;
  function query(sql: string, values?: unknown[]): Promise<pg.QueryResult> {
    signal?.throwIfAborted();
    const result = client.query(sql, values);
    observe(
      result.then(
        () => undefined,
        () => undefined,
      ),
    );
    return result;
  }
  return query;
}

/** Commit freezes the cursor rows and releases their database snapshot before a download waits on its reader. */
export async function openTaskArchive(
  pool: pg.Pool,
  controlPool: pg.Pool,
  actor: Actor,
  workspaceId: string,
  signal?: AbortSignal,
  fence?: ArchiveJobFence,
  recover?: StartRecovery,
): Promise<TaskArchive> {
  signal?.throwIfAborted();
  const client = await pool.connect().catch((error: unknown) => {
    throw operational(error);
  });
  let originalTimeout: ServerQueryLimits | undefined;
  let rolledBack = false;
  let fenced = false;
  let backend: ArchiveBackend | undefined;
  let stopping: Promise<void> | undefined;
  let pending: Promise<void> | undefined;
  const query = observedQuery(client, signal, (settled) => {
    pending = settled;
  });
  const stop = (disconnect: () => Promise<void>) =>
    (stopping ??=
      backend === undefined
        ? disconnect().catch(() => undefined)
        : stopArchiveBackend(
            controlPool,
            backend,
            disconnect,
            pending,
            recover,
          ));
  const cancel =
    signal &&
    addAbortListener(signal, () => {
      void stop(() => client.end()).catch(() => undefined);
    });
  try {
    signal?.throwIfAborted();
    await query('begin read only');
    // COMMIT materializes the cursor before it releases the transaction lock.
    const {
      rows: [lock],
    } = await client.query(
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
    const activity = await query(
      `select pid, backend_start::text as started,
              case when current_setting('transaction_timeout', true) is not null
                   then set_config('transaction_timeout', $1, true)
                   when current_setting('client_connection_check_interval', true) is not null
                   then set_config('client_connection_check_interval', '100ms', true) end
       from pg_stat_activity where pid = pg_backend_pid() /* not null: pid, started */`,
      [`${String(databaseWorkloads.exportCursor.statementTimeoutMs)}ms`],
    );
    backend = activity.rows[0];
    if (backend === undefined)
      throw new Error('The export backend has no activity row.');
    if (fence !== undefined) {
      fenced = true;
      signal?.throwIfAborted();
      await holdArchiveRead(client, fence, actor.accountId);
    }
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
      if (fenced) await stop(() => client.end());
      else await stopping;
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
      if (fence !== undefined) {
        signal?.throwIfAborted();
        await unlockArchiveRead(client, fence);
      }
    } catch (error) {
      failed = true;
      if (fenced) await stop(() => client.end());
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
  // The held cursor outlives its snapshot, so each page checks that the workspace is still visible and not queued for erasure.
  async function fetchVisiblePage() {
    await query('begin read only');
    let committed = false;
    try {
      await query("select set_config('notesapp.account_id', $1, true)", [
        actor.accountId,
      ]);
      const visible = await query(
        'select 1 from public.workspaces where id = $1 and deleting_at is null',
        [workspaceId],
      );
      if (visible.rowCount === 0)
        throw new WorkspaceUnavailableError(workspaceId);
      const page = await query<{ section: number; value: string }>(
        'fetch forward 64 from export_tasks',
      );
      await query('commit');
      committed = true;
      return page;
    } finally {
      if (!committed && !signal?.aborted)
        await client.query('rollback').catch(() => undefined);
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
        const page = await fetchVisiblePage().catch((error: unknown) => {
          if (error instanceof WorkspaceUnavailableError) throw error;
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
