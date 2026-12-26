import type pg from 'pg';
import {
  attachmentKey,
  IncompleteListError,
  isRefusedObjectError,
  stagingKey,
  workspacePrefix,
  type ObjectStore,
} from '../object-store/index.ts';
import { withWorkspaceLockAllowance } from '../pool.ts';
import { isDigest, isUuid } from './identifiers.ts';
import type { AttachmentStore } from './port.ts';

/** How many queued objects of deleted workspaces one reclaim batch takes. */
const reclaimBatchSize = 100;

/** Which deletion of objects failed, and why, without a name of an object. */
export type ObjectDeletionFailure = {
  readonly target: 'images' | 'workspace';
  readonly reason: 'refused' | 'incomplete_list' | 'unavailable';
};

type DeleteObjects = (
  target: ObjectDeletionFailure['target'],
  work: () => Promise<void>,
) => Promise<void>;

/**
 * The deletions of one run. A failure still stops its deletion, and the first
 * one of each target is told, so a store that is away gives no flood of lines.
 */
export function reportedDeletions(
  report: (failure: ObjectDeletionFailure) => void,
): DeleteObjects {
  const told = new Set<ObjectDeletionFailure['target']>();
  return async (target, work) => {
    try {
      await work();
    } catch (error) {
      if (!told.has(target)) {
        told.add(target);
        let reason: ObjectDeletionFailure['reason'] = 'unavailable';
        if (error instanceof IncompleteListError) reason = 'incomplete_list';
        else if (isRefusedObjectError(error, 'list')) reason = 'refused';
        report({ target, reason });
      }
      throw error;
    }
  };
}

/**
 * Deletes the attachment bytes that a workspace deletion queued.
 *
 * The workspace row and its attachment rows are already gone, so the whole
 * workspace directory is dead. The queue row is taken and the bytes are
 * deleted inside one transaction, so a failed deletion returns the row.
 */
async function reclaimDeletedWorkspaces(
  objects: ObjectStore,
  client: pg.PoolClient,
  deleteObjects: DeleteObjects,
): Promise<number> {
  let count = 0;
  for (;;) {
    let taken: readonly { workspace_id: string; object_id: string }[] = [];
    try {
      await client.query('begin');
      const result = await client.query(
        'SELECT workspace_id, object_id, digest FROM public.notesapp_take_attachment_reclaim($1) /* not null: workspace_id, object_id */',
        [reclaimBatchSize],
      );
      taken = result.rows;
      if (taken.length === 0) {
        await client.query('rollback');
        return count;
      }
      const batch = taken;
      await deleteObjects('workspace', async () => {
        for (const row of batch) {
          if (isUuid(row.object_id))
            await objects.remove(stagingKey(row.object_id));
        }
        for (const id of new Set(batch.map((row) => row.workspace_id))) {
          if (!isUuid(id)) continue;
          await objects.removePrefix(workspacePrefix(id));
        }
      });
      await client.query('commit');
    } catch {
      try {
        await client.query('rollback');
      } catch {
        // The connection is unusable; the next run repeats the work.
      }
      return count;
    }
    count += taken.length;
    if (taken.length < reclaimBatchSize) return count;
  }
}

/**
 * The deletion of attachment bytes.
 *
 * @param report told a deletion of objects that failed.
 * @param onReclaimMarked runs inside the locked transaction, after an object
 *   was claimed and before its bytes are deleted.
 */
export function attachmentReclaim(
  pool: pg.Pool,
  objects: ObjectStore,
  report: (failure: ObjectDeletionFailure) => void = () => undefined,
  onReclaimMarked?: (objectId: string) => Promise<void>,
): Pick<AttachmentStore, 'reclaimAttachments'> {
  return {
    async reclaimAttachments(now: Date): Promise<number> {
      const deleteObjects = reportedDeletions(report);
      const cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      let client: pg.PoolClient;
      try {
        client = await pool.connect();
      } catch {
        return 0;
      }

      try {
        const candidatesResult = await client.query(
          'SELECT id, workspace_id, digest, state FROM public.notesapp_reclaim_attachments($1) /* not null: id, workspace_id, digest */',
          [cutoff],
        );

        let count = 0;
        for (const candidate of candidatesResult.rows) {
          try {
            await client.query('begin');
            await withWorkspaceLockAllowance(client, () =>
              client.query(
                'select pg_advisory_xact_lock(hashtext($1::text)::bigint)',
                [candidate.workspace_id],
              ),
            );

            // A reference may have appeared after the candidate was listed.
            const refResult = await client.query(
              'SELECT public.notesapp_has_attachment_content_ref($1, $2) as exists',
              [candidate.workspace_id, candidate.id],
            );
            if (refResult.rows[0]?.exists) {
              await client.query('rollback');
              continue;
            }

            // The mark claims the row for this run. A second run, and a run in
            // another process, gets no row and therefore deletes no bytes.
            const updated = await client.query(
              'SELECT public.notesapp_mark_attachment_unavailable($1, $2) as ok',
              [candidate.workspace_id, candidate.id],
            );
            if (!updated.rows[0]?.ok) {
              await client.query('rollback');
              continue;
            }

            await onReclaimMarked?.(candidate.id);

            // The digest check and both deletions stay inside this locked
            // transaction. A finalize of another object with the same digest
            // holds the same workspace lock, so it cannot pass between the
            // check and the deletion and lose its bytes. It waits, sees no
            // object at the key of the digest, and moves its own upload there.
            const digestStillUsed = await client.query(
              'SELECT public.notesapp_is_attachment_digest_used($1, $2) as exists',
              [candidate.workspace_id, candidate.digest],
            );

            await deleteObjects('images', async () => {
              if (isUuid(candidate.id))
                await objects.remove(stagingKey(candidate.id));
              if (
                !digestStillUsed.rows[0]?.exists &&
                isDigest(candidate.digest) &&
                isUuid(candidate.workspace_id)
              ) {
                await objects.remove(
                  attachmentKey(candidate.workspace_id, candidate.digest),
                );
              }
            });

            await client.query('commit');
            count++;
          } catch {
            try {
              await client.query('rollback');
            } catch {
              // The connection is unusable; the next run repeats the work.
            }
          }
        }

        return (
          count +
          (await reclaimDeletedWorkspaces(objects, client, deleteObjects))
        );
      } finally {
        client.release();
      }
    },
  };
}
