/**
 * The favourites repository: the list of the actor in the open workspace.
 *
 * Every statement names the account of the actor of the transaction, and the
 * row policy binds the same two keys again.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { StoredFavorites, WorkspaceTransaction } from '@tidynotebook/core';
import { workspaceFavorites } from '../favorites-schema.ts';
import type { RepositoryContext } from './context.ts';

export function favoritesRepository(
  context: RepositoryContext,
): Pick<
  WorkspaceTransaction,
  'favorites' | 'saveFavorites' | 'foldersWithoutNote'
> {
  const { client, db, actor, workspaceId } = context;
  return {
    async favorites(): Promise<StoredFavorites> {
      const rows = await db
        .select({
          items: workspaceFavorites.items,
          batches: workspaceFavorites.batches,
        })
        .from(workspaceFavorites)
        .where(
          and(
            eq(workspaceFavorites.workspaceId, workspaceId),
            eq(workspaceFavorites.accountId, actor.accountId),
          ),
        );
      return rows[0] ?? { items: [], batches: [] };
    },

    async saveFavorites({ items, batches }: StoredFavorites): Promise<void> {
      await db
        .insert(workspaceFavorites)
        .values({ workspaceId, accountId: actor.accountId, items, batches })
        .onConflictDoUpdate({
          target: [
            workspaceFavorites.workspaceId,
            workspaceFavorites.accountId,
          ],
          set: { items, batches, updatedAt: sql`now()` },
        });
    },

    async foldersWithoutNote(
      paths: readonly string[],
    ): Promise<readonly string[]> {
      const { rows } = await client.query(
        `select distinct substring(path from '^(.*)/') as folder
         from live_paths
         where workspace_id = $1 and strpos(path, '/') > 0`,
        [workspaceId],
      );
      const withNote = new Set<string>();
      for (const { folder } of rows)
        for (
          let path = folder ?? '';
          path !== '' && !withNote.has(path);
          path = path.slice(0, Math.max(path.lastIndexOf('/'), 0))
        )
          withNote.add(path);
      return paths.filter((path) => !withNote.has(path));
    },
  };
}
