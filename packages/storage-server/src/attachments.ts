/**
 * Attachment persistence and cleanup.
 *
 * The metadata of each attachment lives in PostgreSQL, and its bytes live in
 * the object store of the installation, partitioned by workspace and addressed
 * by their verified SHA-256 digest. Deduplication stays strictly inside one
 * workspace. An upload stages its checked bytes under a key of its own, and a
 * finalize on any server instance promotes them to the key of the digest.
 */
import {
  attachmentReclaim,
  type ObjectDeletionFailure,
} from './attachments/reclaim.ts';
import { attachmentRevisions } from './attachments/revisions.ts';
import { archiveReads } from './attachments/archive-reads.ts';
import { attachmentUploads } from './attachments/uploads.ts';
import { workspaceClients } from './attachments/workspace-client.ts';
import type { AttachmentStore } from './attachments/port.ts';
import {
  clientQueryDeadline,
  databaseWorkloads,
} from './database-workloads.ts';
import type { ObjectStore } from './object-store/index.ts';
import { openPool, poolSizes } from './pool.ts';
import { createTaskArchiveRecovery, openTaskArchive } from './task-archive.ts';
import { defaultConnectionTimeoutMs } from './workspace-store/index.ts';

export type AttachmentStoreHandle = AttachmentStore & {
  readonly close: () => Promise<void>;
};

export type AttachmentStoreOptions = {
  readonly poolSize?: number;
  readonly statementTimeoutMs?: number;
  readonly reportTaskArchiveRecovery?: (pending: number) => void;
  readonly reclaimExpiredArchiveReads?: boolean;
  /** Told a clean-up that could not delete the objects of images. */
  readonly reportDeletionFailure?: (failure: ObjectDeletionFailure) => void;
  /**
   * Runs inside the locked reclaim transaction, after the object was claimed
   * and before its bytes are deleted.
   *
   * The concurrency check of the reclaim needs to act in that window, which no
   * public call can reach. Production composition leaves this undefined.
   */
  readonly onReclaimMarked?: (objectId: string) => Promise<void>;
};

/**
 * Opens an attachment store backed by PostgreSQL and the object store.
 *
 * The caller owns `objects` and closes it after this store.
 */
export function openAttachmentStore(
  databaseUrl: string,
  objects: ObjectStore,
  options: AttachmentStoreOptions = {},
): AttachmentStoreHandle {
  const pool = openPool({
    connectionString: databaseUrl,
    poolName: 'attachments',
    max: options.poolSize ?? poolSizes.attachments,
    // Every pool of this server takes the same bound, for the reason stated
    // beside `defaultConnectionTimeoutMs`.
    connectionTimeoutMillis: defaultConnectionTimeoutMs,
    ...(options.statementTimeoutMs === undefined
      ? {}
      : { statement_timeout: options.statementTimeoutMs }),
  });
  const archiveControl = openPool({
    connectionString: databaseUrl,
    poolName: 'archiveControl',
    max: poolSizes.archiveControl,
    idleTimeoutMillis: 1000,
    connectionTimeoutMillis: defaultConnectionTimeoutMs,
    usePoolTimeouts: true,
    statement_timeout: databaseWorkloads.standard.statementTimeoutMs,
    lock_timeout: databaseWorkloads.standard.lockTimeoutMs,
    query_timeout: clientQueryDeadline(0, databaseWorkloads.standard),
  });
  const taskArchiveRecovery = createTaskArchiveRecovery(
    archiveControl,
    options.reportTaskArchiveRecovery,
    options.reclaimExpiredArchiveReads,
  );

  const withClient = workspaceClients(
    pool,
    archiveControl,
    taskArchiveRecovery.start,
  );

  return {
    objects,
    ...attachmentUploads(objects, withClient),
    ...archiveReads(objects, withClient),
    ...attachmentRevisions(pool, objects, withClient),
    ...attachmentReclaim(
      pool,
      objects,
      options.reportDeletionFailure,
      options.onReclaimMarked,
    ),

    taskArchive: (actor, workspaceId, signal, fence) =>
      openTaskArchive(
        pool,
        archiveControl,
        actor,
        workspaceId,
        signal,
        fence,
        taskArchiveRecovery.start,
      ),

    async close(): Promise<void> {
      await taskArchiveRecovery.close();
      await Promise.all([pool.end(), archiveControl.end()]);
    },
  };
}
