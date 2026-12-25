/**
 * The folders of the open workspace that apps can only read.
 *
 * The opening of a writing transaction reads the marks after the workspace
 * lock, and each change of a mark takes that lock, so the marks stay true to
 * the end of the transaction and a save needs no statement for them.
 */
import { and, asc, eq } from 'drizzle-orm';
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

    async addReadOnlyFolder({
      path,
      movedFrom,
    }: ReadOnlyFolder): Promise<void> {
      held = null;
      await db
        .insert(readOnlyFolders)
        .values({ workspaceId, path, movedFrom })
        .onConflictDoNothing();
    },

    async removeReadOnlyFolder(path: string): Promise<void> {
      held = null;
      await db
        .delete(readOnlyFolders)
        .where(
          and(
            eq(readOnlyFolders.workspaceId, workspaceId),
            eq(readOnlyFolders.path, path),
          ),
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
