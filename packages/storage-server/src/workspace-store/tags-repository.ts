/**
 * The tags repository: the tags of the live notes of the open workspace.
 *
 * Both reads are functions of the database, which check the member one time.
 */
import type {
  TagCount,
  TaggedNote,
  TaggedNoteBoundary,
  UnreadNote,
  WorkspaceTransaction,
} from '@tidynotebook/core';
import type { RepositoryContext } from './context.ts';

export function tagsRepository(
  context: RepositoryContext,
): Pick<
  WorkspaceTransaction,
  'tags' | 'taggedNotes' | 'notesToRead' | 'unreadNotes'
> {
  const { client, workspaceId } = context;
  return {
    async notesToRead(): Promise<number> {
      const { rows } = await client.query(
        'select public.notesapp_notes_to_read($1) as notes /* not null: notes */',
        [workspaceId],
      );
      return rows[0]?.notes ?? 0;
    },

    async unreadNotes(
      after: string,
      limit: number,
      bytes: number,
    ): Promise<readonly UnreadNote[]> {
      const { rows } = await client.query(
        `select file_id as "fileId", revision_id as "revisionId", markdown as text
         from public.notesapp_unread_notes($1, $2, $3, $4)
         /* not null: fileId, revisionId, text */`,
        [workspaceId, after, limit, bytes],
      );
      return rows;
    },

    async tags(limit: number, after?: string): Promise<readonly TagCount[]> {
      const { rows } = await client.query(
        'select key, name, notes from public.notesapp_tags($1, $2, $3) /* not null: key, name, notes */',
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
        `select file_id as "fileId", path, revision_id as "revisionId"
         from public.notesapp_tagged_notes($1, $2, $3, $4, $5)
         /* not null: fileId, path, revisionId */`,
        [workspaceId, key, after?.path ?? null, after?.fileId ?? null, limit],
      );
      return rows;
    },
  };
}
