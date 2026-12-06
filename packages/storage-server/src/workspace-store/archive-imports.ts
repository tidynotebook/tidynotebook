import type {
  ArchiveImportRepository,
  ArchiveImportUpload,
} from '@notesapp/core';
import type { RepositoryContext } from './context.ts';

export function archiveImportRepository({
  client,
  actor,
  workspaceId,
}: RepositoryContext): ArchiveImportRepository {
  async function close(importId: string): Promise<void> {
    await client.query(
      'update public.archive_import_uploads set closed = true, parts = null, generation = null where workspace_id = $1 and account_id = $2 and import_id = $3',
      [workspaceId, actor.accountId, importId],
    );
  }

  return {
    async upload(importId) {
      const { rows } = await client.query<ArchiveImportUpload>(
        'select parts, generation, closed from public.archive_import_uploads where workspace_id = $1 and account_id = $2 and import_id = $3',
        [workspaceId, actor.accountId, importId],
      );
      return rows[0] ?? null;
    },
    async recordParts(importId, parts) {
      await client.query(
        'insert into public.archive_import_uploads (workspace_id, account_id, import_id, parts) values ($1, $2, $3, $4) on conflict do nothing',
        [workspaceId, actor.accountId, importId, JSON.stringify(parts)],
      );
    },
    async publish(importId, generation) {
      const { rows } = await client.query<{ generation: string }>(
        'update public.archive_import_uploads set generation = $4 where workspace_id = $1 and account_id = $2 and import_id = $3 and not closed returning generation',
        [workspaceId, actor.accountId, importId, generation],
      );
      return rows[0]?.generation ?? null;
    },
    close,
    async result(importId) {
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
    async saveResult(importId, result) {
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
      await close(importId);
    },
  };
}
