/**
 * The folder links of the open workspace, for a change that moves notes.
 *
 * The row policies hide every link from a member who cannot publish, but a link
 * also follows the rename of an editor. The functions of the migration therefore
 * read and change it, and they decide from the history whether it may move.
 */
import type { WorkspaceTransaction } from '@tidynotebook/core';
import type { RepositoryContext } from './context.ts';

export function folderLinksRepository({
  client,
  workspaceId,
}: Pick<RepositoryContext, 'client' | 'workspaceId'>): ReturnType<
  WorkspaceTransaction['folderLinks']
> {
  return {
    async list() {
      const { rows } = await client.query(
        `select publication_id as "publicationId", scope_path as path
         from notesapp_folder_links($1) /* not null: publicationId, path */`,
        [workspaceId],
      );
      return rows;
    },

    async follow({ publicationId }, { to, arrived, deviceId }) {
      await client.query('select notesapp_follow_folder($1, $2, $3, $4, $5)', [
        workspaceId,
        publicationId,
        to,
        deviceId,
        [...arrived],
      ]);
    },
  };
}
