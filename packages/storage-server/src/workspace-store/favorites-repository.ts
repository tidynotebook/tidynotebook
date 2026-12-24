/**
 * The favourites repository: the list of the actor in the open workspace.
 *
 * Every statement names the account of the actor of the transaction, and the
 * row policy binds the same two keys again.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { Favorite, WorkspaceTransaction } from '@tidynotebook/core';
import { workspaceFavorites } from '../favorites-schema.ts';
import type { RepositoryContext } from './context.ts';

export function favoritesRepository(
  context: RepositoryContext,
): Pick<WorkspaceTransaction, 'favorites' | 'saveFavorites'> {
  const { db, actor, workspaceId } = context;
  return {
    async favorites(): Promise<readonly Favorite[]> {
      const rows = await db
        .select({ items: workspaceFavorites.items })
        .from(workspaceFavorites)
        .where(
          and(
            eq(workspaceFavorites.workspaceId, workspaceId),
            eq(workspaceFavorites.accountId, actor.accountId),
          ),
        );
      return rows[0]?.items ?? [];
    },

    async saveFavorites(items: readonly Favorite[]): Promise<void> {
      await db
        .insert(workspaceFavorites)
        .values({ workspaceId, accountId: actor.accountId, items })
        .onConflictDoUpdate({
          target: [
            workspaceFavorites.workspaceId,
            workspaceFavorites.accountId,
          ],
          set: { items, updatedAt: sql`now()` },
        });
    },
  };
}
