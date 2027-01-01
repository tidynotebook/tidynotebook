import { permitRead } from '@tidynotebook/core';
import {
  archiveNotes,
  archivePlanById,
  archivePlanByPath,
} from '../archive-queries.ts';
import { setQueryWorkload } from '../pool.ts';
import { membershipRepository } from '../workspace-store/membership-repository.ts';
import type { ObjectStore } from '../object-store/index.ts';
import { missingImages } from './missing-images.ts';
import type { AttachmentStore } from './port.ts';
import type { WithWorkspaceClient } from './workspace-client.ts';

/** What an export of a workspace reads before and while it writes its archive. */
export function archiveReads(
  objects: ObjectStore,
  withClient: WithWorkspaceClient,
): Pick<
  AttachmentStore,
  'permitArchiveRead' | 'archivePlan' | 'missingImages' | 'readArchiveNotes'
> {
  return {
    permitArchiveRead(actor, workspaceId, signal, readFence) {
      return withClient(
        actor,
        workspaceId,
        async (client) => {
          const permitted = await permitRead(
            membershipRepository({ client, workspaceId }),
            actor,
            workspaceId,
          );
          if (!permitted.ok) return permitted;
          const { rows } = await client.query(
            'select name, personal, icon_text, icon_color from workspaces where id = $1',
            [workspaceId],
          );
          return { ok: true, value: rows[0]?.name ?? '' };
        },
        { readOnly: true, signal, readFence },
      );
    },

    async archivePlan(
      actor,
      workspaceId,
      after,
      limit,
      order = 'path',
      signal,
      readFence,
    ) {
      return withClient(
        actor,
        workspaceId,
        async (client) => {
          await setQueryWorkload(client, 'bulkRead');
          signal?.throwIfAborted();
          const rows = await client.query<{
            id: string;
            path: string;
            kind: string;
            head_revision_id: string;
            size: string;
            digest: string;
            object_id: string | null;
            updated_at: Date;
          }>(order === 'id' ? archivePlanById : archivePlanByPath, [
            workspaceId,
            after,
            Math.max(1, Math.trunc(limit)),
          ]);
          return rows.rows.map((row) => ({
            fileId: row.id,
            path: row.path,
            kind: row.kind === 'attachment' ? 'attachment' : 'note',
            headRevisionId: row.head_revision_id,
            size: Number(row.size),
            updatedAt: row.updated_at,
            image:
              row.object_id === null
                ? null
                : { digest: row.digest, objectId: row.object_id },
          }));
        },
        { readOnly: true, signal, readFence },
      );
    },

    missingImages: (workspaceId, files, signal) =>
      missingImages(objects, workspaceId, files, signal),

    async readArchiveNotes(actor, workspaceId, revisionIds, signal, readFence) {
      if (revisionIds.length === 0) return new Map();
      return withClient(
        actor,
        workspaceId,
        async (client) => {
          await setQueryWorkload(client, 'bulkRead');
          signal?.throwIfAborted();
          const result = await client.query(archiveNotes, [
            workspaceId,
            revisionIds,
          ]);
          return new Map(result.rows.map((row) => [row.id, row.markdown]));
        },
        { readOnly: true, signal, readFence },
      );
    },
  };
}
