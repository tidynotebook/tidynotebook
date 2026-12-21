import { drizzle } from 'drizzle-orm/node-postgres';
import { permitRead } from '@tidynotebook/core';
import {
  archiveNotes,
  archivePlanById,
  archivePlanByPath,
} from '../archive-queries.ts';
import { setQueryWorkload } from '../pool.ts';
import { membershipRepository } from '../workspace-store/membership-repository.ts';
import type { AttachmentStore } from './port.ts';
import type { WithWorkspaceClient } from './workspace-client.ts';

/** What an export of a workspace reads before and while it writes its archive. */
export function archiveReads(
  withClient: WithWorkspaceClient,
): Pick<
  AttachmentStore,
  'permitArchiveRead' | 'archivePlan' | 'readArchiveNotes'
> {
  return {
    permitArchiveRead(actor, workspaceId, signal, readFence) {
      return withClient(
        actor,
        workspaceId,
        (client) =>
          permitRead(
            membershipRepository({ db: drizzle({ client }), workspaceId }),
            actor,
            workspaceId,
          ),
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
          }));
        },
        { readOnly: true, signal, readFence },
      );
    },

    async readArchiveNotes(actor, workspaceId, revisionIds, signal, readFence) {
      if (revisionIds.length === 0) return new Map();
      return withClient(
        actor,
        workspaceId,
        async (client) => {
          await setQueryWorkload(client, 'bulkRead');
          signal?.throwIfAborted();
          const result = await client.query<{ id: string; markdown: string }>(
            archiveNotes,
            [workspaceId, revisionIds],
          );
          return new Map(result.rows.map((row) => [row.id, row.markdown]));
        },
        { readOnly: true, signal, readFence },
      );
    },
  };
}
