/**
 * The folder links of the open workspace, for a change that moves notes.
 *
 * The row policies hide every link from a member who cannot publish, but a link
 * also follows the rename of an editor. The functions of the migration therefore
 * read and change it, and they decide from the history whether it may move.
 */
import type { FolderLinkRepository } from '@tidynotebook/core';
import type { RepositoryContext } from './context.ts';

export function folderLinksRepository({
  client,
  workspaceId,
}: Pick<RepositoryContext, 'client' | 'workspaceId'>): FolderLinkRepository {
  return {
    async list() {
      const { rows } = await client.query(
        `select publication_id as "publicationId", scope_path as path, closed
         from notesapp_folder_links($1)
         /* not null: publicationId, path, closed */`,
        [workspaceId],
      );
      return rows;
    },

    async holdsOtherNotes(folder, except) {
      const { rows } = await client.query(
        `select exists (
           select 1 from files f
           where f.workspace_id = $1 and f.kind = 'note' and not f.deleted
             and f.head_revision_id is not null
             and starts_with(f.path, $2::text || '/')
             and f.id <> all($3::uuid[])
         ) as held /* not null: held */`,
        [workspaceId, folder, except],
      );
      return rows[0]?.held === true;
    },

    async follow({ publicationId }, to, deviceId) {
      await client.query('select notesapp_follow_folder($1, $2, $3, $4)', [
        workspaceId,
        publicationId,
        to,
        deviceId,
      ]);
    },

    async openAgain({ publicationId }) {
      await client.query('select notesapp_open_folder_again($1, $2)', [
        workspaceId,
        publicationId,
      ]);
    },

    async checkFilled({ publicationId }) {
      await client.query('select notesapp_check_filled_folder($1, $2)', [
        workspaceId,
        publicationId,
      ]);
    },
  };
}
