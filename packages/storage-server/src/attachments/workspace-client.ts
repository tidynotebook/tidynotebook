import { addAbortListener } from 'node:events';
import type { Actor, ArchiveJobFence } from '@tidynotebook/core';
import type pg from 'pg';
import { assertArchiveJobFence } from '../archive-job-fence.ts';
import { withWorkspaceLockAllowance } from '../pool.ts';
import {
  cancelArchiveQuery,
  holdArchiveRead,
  stopArchiveBackend,
  unlockArchiveRead,
  type ArchiveBackend,
  type StartRecovery,
} from '../task-archive.ts';
import { operational } from '../workspace-store/errors.ts';
import { WorkspaceUnavailableError } from '../workspace-store/index.ts';
import { changesNothing } from '../workspace-store/transaction.ts';

export type WorkspaceClientOptions = {
  readonly readOnly?: true;
  readonly archiveFence?: ArchiveJobFence | undefined;
  readonly readFence?: ArchiveJobFence | undefined;
  readonly signal?: AbortSignal | undefined;
};

/**
 * Runs one action in a transaction of its own, as `actor`, on a workspace
 * that the actor can see. A write holds the lock of the workspace.
 */
export type WithWorkspaceClient = <T>(
  actor: Actor,
  workspaceId: string,
  action: (client: pg.PoolClient) => Promise<T>,
  options?: WorkspaceClientOptions,
) => Promise<T>;

/** `archiveControl` cancels a query of `pool` when its signal aborts. */
export function workspaceClients(
  pool: pg.Pool,
  archiveControl: pg.Pool,
  startRecovery: StartRecovery,
): WithWorkspaceClient {
  return async function withClient<T>(
    actor: Actor,
    workspaceId: string,
    action: (client: pg.PoolClient) => Promise<T>,
    options: WorkspaceClientOptions = {},
  ): Promise<T> {
    const { signal, readFence } = options;
    signal?.throwIfAborted();
    let client: pg.PoolClient;
    try {
      client = await pool.connect();
    } catch (error) {
      throw operational(error);
    }
    let cancel: Disposable | undefined;
    let cancelling: Promise<void> | undefined;
    let pending: Promise<void> | undefined;
    let backend: ArchiveBackend | undefined;
    let held = false;
    const stop = (registered: ArchiveBackend) =>
      (cancelling ??= stopArchiveBackend(
        archiveControl,
        registered,
        () => client.end(),
        pending,
        startRecovery,
      ));
    async function transact(): Promise<T> {
      signal?.throwIfAborted();
      await client.query(
        changesNothing(actor, options) ? 'begin read only' : 'begin',
      );
      signal?.throwIfAborted();
      if (readFence) {
        held = true;
        await holdArchiveRead(client, readFence, actor.accountId);
      }
      if (options.archiveFence)
        await assertArchiveJobFence(
          client,
          actor.accountId,
          options.archiveFence,
        );
      signal?.throwIfAborted();
      await client.query("select set_config('notesapp.account_id', $1, true)", [
        actor.accountId,
      ]);
      signal?.throwIfAborted();
      if (!options.readOnly)
        await withWorkspaceLockAllowance(client, () =>
          client.query(
            'select pg_advisory_xact_lock(hashtext($1::text)::bigint)',
            [workspaceId],
          ),
        );
      signal?.throwIfAborted();
      const seen = await client.query(
        'select id from workspaces where id = $1',
        [workspaceId],
      );
      if (seen.rowCount === 0) throw new WorkspaceUnavailableError(workspaceId);
      signal?.throwIfAborted();
      const result = await action(client);
      signal?.throwIfAborted();
      await client.query('commit');
      if (readFence) {
        signal?.throwIfAborted();
        await unlockArchiveRead(client, readFence);
        held = false;
      }
      return result;
    }
    try {
      signal?.throwIfAborted();
      if (signal || readFence) {
        const {
          rows: [registered],
        } = await client.query(
          'select pid, backend_start::text as started from pg_stat_activity where pid = pg_backend_pid() /* not null: pid, started */',
        );
        signal?.throwIfAborted();
        if (registered === undefined)
          throw new Error('The export backend has no activity row.');
        backend = registered;
        if (signal)
          cancel = addAbortListener(signal, () => {
            if (held) {
              void stop(registered).catch(() => undefined);
              return;
            }
            // If the control connection fails, the query still has a database deadline.
            cancelling = cancelArchiveQuery(archiveControl, registered).catch(
              () => undefined,
            );
          });
      }
      const work = transact();
      if (readFence)
        pending = work.then(
          () => undefined,
          () => undefined,
        );
      return await work;
    } catch (err: unknown) {
      if (held && backend) await stop(backend);
      else {
        await cancelling;
        try {
          await client.query('rollback');
        } catch {
          // Rollback failure is ignored after an error.
        }
      }
      signal?.throwIfAborted();
      const failure = operational(err);
      throw failure.kind === 'unavailable' ? failure : err;
    } finally {
      cancel?.[Symbol.dispose]();
      try {
        await cancelling;
      } finally {
        client.release(held || signal?.aborted);
      }
    }
  };
}
