/**
 * The folders of the open workspace that apps can only read.
 *
 * The opening of a writing transaction reads the marks after the workspace
 * lock, and each change of a mark takes that lock, so the marks stay true to
 * the end of the transaction and a save needs no statement for them.
 */
import { asc, eq } from 'drizzle-orm';
import type {
  ReadOnlyFolder,
  ReadOnlyFolderRepository,
} from '@tidynotebook/core';
import { readOnlyFolders } from '../read-only-folders-schema.ts';
import type { RepositoryContext } from './context.ts';

/** The part of the open transaction that the marks need. */
export type ReadOnlyFolderContext = Pick<
  RepositoryContext,
  'client' | 'db' | 'workspaceId' | 'openingFolders'
>;

export function readOnlyFoldersRepository(
  context: ReadOnlyFolderContext,
): ReadOnlyFolderRepository {
  const { client, db, workspaceId } = context;
  let held = context.openingFolders ?? null;
  return {
    async readOnlyFolders(): Promise<readonly ReadOnlyFolder[]> {
      held ??= await db
        .select({
          path: readOnlyFolders.path,
          movedFrom: readOnlyFolders.movedFrom,
        })
        .from(readOnlyFolders)
        .where(eq(readOnlyFolders.workspaceId, workspaceId))
        .orderBy(asc(readOnlyFolders.path));
      return held;
    },

    async addReadOnlyFolders(
      folders: readonly ReadOnlyFolder[],
    ): Promise<void> {
      if (folders.length === 0) return;
      held = null;
      await client.query(
        `insert into read_only_folders (workspace_id, path, moved_from)
         select $1, folder.path, folder.moved_from
         from unnest($2::text[], $3::text[]) as folder(path, moved_from)
         on conflict do nothing`,
        [
          workspaceId,
          folders.map(({ path }) => path),
          folders.map(({ movedFrom }) => movedFrom),
        ],
      );
    },

    async removeReadOnlyFolders(paths: readonly string[]): Promise<void> {
      if (paths.length === 0) return;
      held = null;
      await client.query(
        `delete from read_only_folders
         where workspace_id = $1 and path = any($2::text[])`,
        [workspaceId, paths],
      );
    },

    async filesBelow(folders: readonly string[]) {
      if (folders.length === 0) return new Map();
      const { rows } = await client.query(
        `select folder.path,
                count(f.id) filter (where not f.deleted) as live,
                count(f.id) as all
         from unnest($2::text[]) as folder(path)
         left join files f on f.workspace_id = $1
           and f.head_revision_id is not null
           and starts_with(f.path, folder.path || '/')
         group by folder.path /* not null: path, live, all */`,
        [workspaceId, folders],
      );
      return new Map(
        rows.map(({ path, live, all }) => [
          path,
          { live: Number(live), all: Number(all) },
        ]),
      );
    },
  };
}
