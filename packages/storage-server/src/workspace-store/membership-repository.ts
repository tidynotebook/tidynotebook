/**
 * The membership repository: the actor's role in the open workspace.
 *
 * It reads the membership row inside the workspace transaction.
 */
import { and, eq, sql } from 'drizzle-orm';
import type { Role, WorkspaceTransaction } from '@tidynotebook/core';
import { memberships } from '../schema.ts';
import { assertUuid } from './errors.ts';
import type { RepositoryContext } from './context.ts';

/** Builds the membership slice of the port over one open transaction. */
export function membershipRepository(
  context: Pick<RepositoryContext, 'db' | 'workspaceId'> &
    Partial<Pick<RepositoryContext, 'actor' | 'openingRole'>>,
): Pick<WorkspaceTransaction, 'role'> {
  const { actor, db, openingRole, workspaceId } = context;
  return {
    async role(accountId: string): Promise<Role | null> {
      assertUuid(accountId, 'the account');
      if (accountId === actor?.accountId) {
        const role = openingRole?.take();
        if (role !== undefined) return role;
      }
      const rows = await db
        .select({
          role: sql<Role>`notesapp_member_role(${memberships.workspaceId})`,
        })
        .from(memberships)
        .where(
          and(
            eq(memberships.workspaceId, workspaceId),
            eq(memberships.accountId, accountId),
          ),
        );
      return rows[0]?.role ?? null;
    },
  };
}
