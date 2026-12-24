/**
 * The tags repository: the tags of the live notes of the open workspace.
 *
 * Each read joins the head of the note, so a row that a server of an earlier
 * release left behind never counts.
 */
import type {
  TagCount,
  TaggedNote,
  TaggedNoteBoundary,
  WorkspaceTransaction,
} from '@tidynotebook/core';
import type { RepositoryContext } from './context.ts';

export function tagsRepository(
  context: RepositoryContext,
): Pick<WorkspaceTransaction, 'tags' | 'taggedNotes'> {
  const { client, workspaceId } = context;
  return {
    async tags(limit: number, after?: string): Promise<readonly TagCount[]> {
      const { rows } = await client.query(
        `select t.key, mode() within group (order by t.name) as name,
                count(*)::int as notes
         from note_tags t
         join files f
           on f.workspace_id = t.workspace_id and f.id = t.file_id
          and f.head_revision_id = t.revision_id and not f.deleted
         where t.workspace_id = $1 and t.key > $2
         group by t.key
         order by t.key
         limit $3 /* not null: key, name, notes */`,
        [workspaceId, after ?? '', limit],
      );
      return rows;
    },

    async taggedNotes(
      key: string,
      limit: number,
      after?: TaggedNoteBoundary,
    ): Promise<readonly TaggedNote[]> {
      const { rows } = await client.query(
        `select f.id as "fileId", f.path, t.revision_id as "revisionId"
         from note_tags t
         join files f
           on f.workspace_id = t.workspace_id and f.id = t.file_id
          and f.head_revision_id = t.revision_id and not f.deleted
         where t.workspace_id = $1 and t.key = $2
           and ($3::text is null or (f.path, f.id) > ($3::text, $4::uuid))
         order by f.path, f.id
         limit $5 /* not null: fileId, path, revisionId */`,
        [workspaceId, key, after?.path ?? null, after?.fileId ?? null, limit],
      );
      return rows;
    },
  };
}
