import type { WorkspaceTransaction } from '@notesapp/core';
import type { RepositoryContext } from './context.ts';

export function archiveImportRepository({
  client,
  actor,
  workspaceId,
}: RepositoryContext): Pick<
  WorkspaceTransaction,
  'archiveImportResult' | 'saveArchiveImportResult'
> {
  return {
    async archiveImportResult(importId) {
      const {
        rows: [row],
      } = await client.query<{
        notes: number;
        attachments: number;
        skipped_files: number;
        skipped_kinds: string[];
      }>(
        'select notes, attachments, skipped_files, skipped_kinds from public.archive_import_results where workspace_id = $1 and account_id = $2 and import_id = $3',
        [workspaceId, actor.accountId, importId],
      );
      if (!row) return null;
      return {
        notes: row.notes,
        attachments: row.attachments,
        skipped: { files: row.skipped_files, kinds: row.skipped_kinds },
      };
    },
    async saveArchiveImportResult(importId, result) {
      await client.query(
        'insert into public.archive_import_results (workspace_id, account_id, import_id, notes, attachments, skipped_files, skipped_kinds) values ($1, $2, $3, $4, $5, $6, $7)',
        [
          workspaceId,
          actor.accountId,
          importId,
          result.notes,
          result.attachments,
          result.skipped.files,
          result.skipped.kinds,
        ],
      );
    },
  };
}
