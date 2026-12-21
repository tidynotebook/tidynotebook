import type {
  WorkspaceErasureQueue,
  WorkspaceErasureStore,
} from '@tidynotebook/core';
import { setQueryWorkload } from '../pool.ts';
import { assertUuid } from './stored-values.ts';
import type { IdentityTransactions } from './transactions.ts';

/** The erasure of deleted workspaces, one batch at a time. */
export function workspaceErasure({
  inTransaction,
}: IdentityTransactions): WorkspaceErasureStore {
  return {
    async erasureQueue(): Promise<WorkspaceErasureQueue> {
      return inTransaction(null, null, async (client) => {
        const rows = await client.query<{
          next_workspace_id: string | null;
          queued: number;
          oldest_requested_at: Date | null;
        }>('select * from notesapp_workspace_erasure_queue()');
        const row = rows.rows[0];
        return {
          nextWorkspaceId: row?.next_workspace_id ?? null,
          queued: row?.queued ?? 0,
          oldestRequestedAt: row?.oldest_requested_at ?? null,
        };
      });
    },

    async eraseWorkspaceBatch(
      workspaceId: string,
      limit: number,
    ): Promise<boolean> {
      assertUuid(workspaceId, 'the workspace');
      // A batch runs under the standard limit, so no erase statement holds
      // its locks longer than a standard request.
      return inTransaction(null, null, async (client) => {
        await setQueryWorkload(client, 'standard');
        const rows = await client.query<{ done: boolean }>(
          'select notesapp_erase_workspace_batch($1, $2) as done',
          [workspaceId, limit],
        );
        return rows.rows[0]?.done === true;
      });
    },

    async noteErasureFailure(workspaceId: string): Promise<number> {
      assertUuid(workspaceId, 'the workspace');
      return inTransaction(null, null, async (client) => {
        const rows = await client.query<{ attempts: number | null }>(
          'select notesapp_note_workspace_erasure_failure($1) as attempts',
          [workspaceId],
        );
        return rows.rows[0]?.attempts ?? 0;
      });
    },
  };
}
