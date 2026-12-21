import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';
import {
  OperationalError,
  type Actor,
  type AttachmentObjectRecord,
} from '@tidynotebook/core';
import { storedAttachmentState, storedMediaType } from '../attachment-row.ts';
import {
  attachmentKey,
  importAttachmentKey,
  legacyStagingKey,
  stagingKey,
  type ObjectStore,
} from '../object-store/index.ts';
import { attachmentObjects } from '../schema.ts';
import { WorkspaceUnavailableError } from '../workspace-store/index.ts';
import { contentWriteReserveBytes } from '../workspace-store/sync-quota.ts';
import type { AttachmentStore } from './port.ts';
import type { WithWorkspaceClient } from './workspace-client.ts';

type Finalized = Awaited<
  ReturnType<AttachmentStore['finalizeAttachmentObject']>
>;

/** Finalizes one object while the transaction holds the lock of its row. */
async function finalizeLocked(
  client: PoolClient,
  objects: ObjectStore,
  actor: Actor,
  workspaceId: string,
  objectId: string,
  expectedDigest: string,
  archive: Parameters<AttachmentStore['finalizeAttachmentObject']>[4],
): Promise<Finalized> {
  const selectResult = await client.query<{
    id: string;
    workspace_id: string;
    digest: string;
    size: string;
    media_type: string;
    width: number | null;
    height: number | null;
    state: string;
    created_at: Date;
    finalized_at: Date | null;
  }>(
    'SELECT * FROM attachment_objects WHERE workspace_id = $1 AND id = $2 FOR UPDATE',
    [workspaceId, objectId],
  );
  if (selectResult.rowCount === 0) {
    return { ok: false, error: 'not_found' };
  }
  const row = selectResult.rows[0];
  if (!row) return { ok: false, error: 'not_found' };

  if (row.state === 'unavailable') {
    return { ok: false, error: 'already_unavailable' };
  }
  if (row.digest !== expectedDigest.toLowerCase()) {
    return { ok: false, error: 'invalid_content' };
  }

  if (row.state === 'temporary') {
    // The staged bytes move to the key of their digest. When that key
    // already holds the same bytes, the staged copy goes. An upload
    // that was in flight across the upgrade to record 0192 staged its
    // bytes at the older path of the file store. An object whose bytes
    // are in no place has nothing to finalize.
    const target = attachmentKey(workspaceId, row.digest);
    const present = archive
      ? await objects.promote(
          importAttachmentKey(
            workspaceId,
            actor.accountId,
            archive.importId,
            archive.fence.id,
            objectId,
          ),
          target,
        )
      : (await objects.promote(stagingKey(objectId), target)) ||
        (await objects.promote(legacyStagingKey(objectId), target));
    if (!present) return { ok: false, error: 'not_found' };
    const updateResult = await client.query<{ finalized_at: Date }>(
      "UPDATE attachment_objects SET state = 'finalized', finalized_at = clock_timestamp() WHERE workspace_id = $1 AND id = $2 RETURNING finalized_at",
      [workspaceId, objectId],
    );
    const finalizedAt = updateResult.rows[0]?.finalized_at ?? new Date();
    return {
      ok: true,
      object: {
        workspaceId: row.workspace_id,
        id: row.id,
        digest: row.digest,
        size: Number(row.size),
        mediaType: storedMediaType(row.media_type),
        width: row.width,
        height: row.height,
        state: 'finalized',
        createdAt: row.created_at.toISOString(),
        finalizedAt: finalizedAt.toISOString(),
      },
    };
  }

  // Already finalized
  return {
    ok: true,
    object: {
      workspaceId: row.workspace_id,
      id: row.id,
      digest: row.digest,
      size: Number(row.size),
      mediaType: storedMediaType(row.media_type),
      width: row.width,
      height: row.height,
      state: 'finalized',
      createdAt: row.created_at.toISOString(),
      finalizedAt: (row.finalized_at ?? row.created_at).toISOString(),
    },
  };
}

/** How an uploaded file becomes an attachment object of a workspace. */
export function attachmentUploads(
  objects: ObjectStore,
  withClient: WithWorkspaceClient,
): Pick<
  AttachmentStore,
  | 'stageAttachmentBytes'
  | 'saveTemporaryAttachment'
  | 'getAttachmentObject'
  | 'finalizeAttachmentObject'
  | 'workspaceRoom'
> {
  return {
    async stageAttachmentBytes(objectId, body, size): Promise<void> {
      await objects.write(stagingKey(objectId), body, size);
    },

    async saveTemporaryAttachment(
      actor,
      workspaceId,
      object,
      archiveFence,
    ): Promise<void> {
      await withClient(
        actor,
        workspaceId,
        async (client) => {
          const db = drizzle({ client });
          await db.insert(attachmentObjects).values({
            workspaceId,
            id: object.id,
            digest: object.digest.toLowerCase(),
            size: object.size,
            mediaType: object.mediaType,
            width: object.width,
            height: object.height,
            state: 'temporary',
          });
        },
        { archiveFence },
      ).catch(async (error: unknown) => {
        // A deleted workspace never gets the row, so its staged bytes go now.
        if (error instanceof WorkspaceUnavailableError)
          await objects.remove(stagingKey(object.id)).catch(() => undefined);
        throw error;
      });
    },

    async getAttachmentObject(
      actor,
      workspaceId,
      objectId,
    ): Promise<AttachmentObjectRecord | null> {
      return withClient(actor, workspaceId, async (client) => {
        const db = drizzle({ client });
        const rows = await db
          .select()
          .from(attachmentObjects)
          .where(
            and(
              eq(attachmentObjects.workspaceId, workspaceId),
              eq(attachmentObjects.id, objectId),
            ),
          );
        const row = rows[0];
        if (!row) return null;
        return {
          workspaceId: row.workspaceId,
          id: row.id,
          digest: row.digest,
          size: Number(row.size),
          mediaType: storedMediaType(row.mediaType),
          width: row.width,
          height: row.height,
          state: storedAttachmentState(row.state),
          createdAt: row.createdAt.toISOString(),
          finalizedAt: row.finalizedAt ? row.finalizedAt.toISOString() : null,
        };
      });
    },

    async finalizeAttachmentObject(
      actor,
      workspaceId,
      objectId,
      expectedDigest,
      archive,
    ): Promise<Finalized> {
      return withClient(
        actor,
        workspaceId,
        (client) =>
          finalizeLocked(
            client,
            objects,
            actor,
            workspaceId,
            objectId,
            expectedDigest,
            archive,
          ),
        { archiveFence: archive?.fence },
      );
    },

    async workspaceRoom(actor, workspaceId) {
      return withClient(actor, workspaceId, async (client) => {
        const rows = await client.query<{
          used_bytes: string;
          limit_bytes: string;
        }>('select used_bytes, limit_bytes from notesapp_account_usage($1)', [
          workspaceId,
        ]);
        const row = rows.rows[0];
        if (row === undefined)
          throw new OperationalError(
            'unexpected',
            'Tidy Notebook: the workspace has no owner account.',
          );
        const room =
          BigInt(row.limit_bytes) -
          contentWriteReserveBytes -
          BigInt(row.used_bytes);
        return room > 0n ? room : 0n;
      });
    },
  };
}
