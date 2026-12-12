import type {
  ArchiveImportRepository,
  ArchiveImportResult,
  ArchiveImportUpload,
} from '@tidynotebook/core';
import {
  importAttachmentKey,
  importAttemptKey,
  importKey,
} from '../object-store/keys.ts';
import type { RepositoryContext } from './context.ts';

export function archiveImportRepository({
  client,
  actor,
  workspaceId,
}: RepositoryContext): ArchiveImportRepository {
  async function queueDelete(
    key: string,
    generation: string,
    action: 'object' | 'session',
  ): Promise<void> {
    // A provider can finish a write after the request and its immediate
    // delete end. Keep the queued delete for the scheduled recheck.
    await client.query(
      `insert into public.archive_import_deletes (workspace_id, account_id, object_key, action, generation, due_at)
       values ($1, $2, $3, $4, $5, clock_timestamp() + interval '1 hour') on conflict do nothing`,
      [workspaceId, actor.accountId, key, action, generation],
    );
  }

  async function close(
    importId: string,
    unstartedOnly: boolean,
  ): Promise<boolean> {
    const { rows } = await client.query<{ closed: boolean }>(
      `with closed as (
         update public.archive_import_uploads set closed = true, parts = null, previous_parts = '[]', generation = null
           where workspace_id = $1 and account_id = $2 and import_id = $3
             and (not $5 or committed_files = 0) returning session_id
       ), queued as (
         insert into public.archive_import_deletes (workspace_id, account_id, object_key, action, session_id, due_at)
         select $1, $2, $4, action, case when action = 'session' then session_id end,
           clock_timestamp() + interval '1 hour' from closed, unnest(array['session','marker','object']) as action
         on conflict do nothing
       )
       select exists (select 1 from closed) as closed`,
      [
        workspaceId,
        actor.accountId,
        importId,
        importKey(workspaceId, actor.accountId, importId),
        unstartedOnly,
      ],
    );
    return rows[0]?.closed ?? false;
  }

  return {
    async recordPartActivity(importId) {
      await client.query(
        'select public.notesapp_record_archive_part_activity($1, $2)',
        [workspaceId, importId],
      );
    },
    async status(importId) {
      const { rows } = await client.query<{
        result: ArchiveImportResult | null;
        upload: ArchiveImportUpload | null;
      }>(
        `select
          (select jsonb_build_object('notes', notes, 'attachments', attachments,
            'skipped', jsonb_build_object('files', skipped_files, 'kinds', skipped_kinds))
           from public.archive_import_results where workspace_id = $1 and account_id = $2 and import_id = $3) as result,
          (select jsonb_build_object('parts', parts, 'previousParts', previous_parts, 'generation', generation, 'closed', closed, 'sessionId', session_id,
            'progress', case when total_files is not null then jsonb_build_object('files', committed_files, 'total', total_files,
              'digest', archive_digest) end)
           from public.archive_import_uploads where workspace_id = $1 and account_id = $2 and import_id = $3) as upload`,
        [workspaceId, actor.accountId, importId],
      );
      return rows[0] ?? { result: null, upload: null };
    },
    async recordParts(importId, parts, sessionId) {
      await client.query(
        `insert into public.archive_import_uploads as existing (workspace_id, account_id, import_id, parts, session_id) values ($1, $2, $3, $4, $5)
         on conflict (workspace_id, account_id, import_id) do update set parts = excluded.parts,
           previous_parts = case when existing.parts is null then existing.previous_parts
             else existing.previous_parts || jsonb_build_array(existing.parts) end
         where not existing.closed and existing.parts is distinct from excluded.parts`,
        [
          workspaceId,
          actor.accountId,
          importId,
          parts === null ? null : JSON.stringify(parts),
          sessionId,
        ],
      );
    },
    async queueAttemptDelete(importId, generation, attachmentId) {
      const key =
        attachmentId === undefined
          ? importAttemptKey(workspaceId, actor.accountId, importId, generation)
          : importAttachmentKey(
              workspaceId,
              actor.accountId,
              importId,
              generation,
              attachmentId,
            );
      await queueDelete(key, generation, 'object');
    },
    queueUploadDelete(importId, generation) {
      return queueDelete(
        importKey(workspaceId, actor.accountId, importId),
        generation,
        'session',
      );
    },
    async confirmUpload(importId, generation, sessionId) {
      const { rows } = await client.query<{ confirmed: boolean }>(
        'select public.notesapp_confirm_archive_upload($1, $2, $3, $4) as confirmed',
        [workspaceId, importId, generation, sessionId],
      );
      return rows[0]?.confirmed === true;
    },
    async retire(importId, sessionId) {
      await client.query(
        `insert into public.archive_import_uploads as existing (workspace_id, account_id, import_id, session_id, closed)
         values ($1, $2, $3, $4, true)
         on conflict (workspace_id, account_id, import_id) do update set
           session_id = coalesce(existing.session_id, excluded.session_id)`,
        [workspaceId, actor.accountId, importId, sessionId],
      );
      await close(importId, false);
    },
    async publish(importId, generation) {
      const { rows } = await client.query<{ generation: string }>(
        'update public.archive_import_uploads set generation = $4 where workspace_id = $1 and account_id = $2 and import_id = $3 and not closed returning generation',
        [workspaceId, actor.accountId, importId, generation],
      );
      return rows[0]?.generation ?? null;
    },
    closeUnstarted: (importId) => close(importId, true),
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
    async matchesProgress(importId, files, digest) {
      const { rowCount } = await client.query(
        `select 1 from public.archive_import_uploads
           where workspace_id = $1 and account_id = $2 and import_id = $3
             and not closed and committed_files = $4 and archive_digest = $5`,
        [workspaceId, actor.accountId, importId, files, digest],
      );
      return rowCount === 1;
    },
    async recordProgress(importId, previousFiles, progress) {
      const { rowCount } = await client.query(
        `update public.archive_import_uploads set committed_files = $5, total_files = $6, archive_digest = $7
           where workspace_id = $1 and account_id = $2 and import_id = $3
             and not closed and committed_files = $4 and (total_files is null or total_files = $6)`,
        [
          workspaceId,
          actor.accountId,
          importId,
          previousFiles,
          progress.files,
          progress.total,
          progress.digest,
        ],
      );
      if (rowCount !== 1)
        throw new Error('The import has unexpected committed progress.');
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
      await close(importId, false);
    },
  };
}
