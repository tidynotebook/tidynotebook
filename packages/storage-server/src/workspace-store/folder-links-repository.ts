/**
 * The folder links of the open workspace, for a change that moves notes.
 *
 * The row policies hide every link from a member who cannot publish, but a link
 * also follows the rename of an editor. The functions of the migration therefore
 * read and change it, and they decide from the history whether it may move.
 */
import {
  maxPublishedLinksPerWorkspace,
  type WorkspaceTransaction,
} from '@tidynotebook/core';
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
        `select publication_id as "publicationId", scope_path as path, closed
         from notesapp_folder_links($1)
         /* not null: publicationId, path, closed */`,
        [workspaceId],
      );
      return rows;
    },

    async keepsNotes({ publicationId }, except) {
      const { rows } = await client.query(
        'select notesapp_folder_keeps_notes($1, $2, $3) as kept /* not null: kept */',
        [workspaceId, publicationId, [...except]],
      );
      return rows[0]?.kept === true;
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
      await client.query('select notesapp_open_folder_again($1, $2, $3)', [
        workspaceId,
        publicationId,
        maxPublishedLinksPerWorkspace,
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
