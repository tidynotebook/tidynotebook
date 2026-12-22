/**
 * The membership repository: the actor's role in the open workspace.
 *
 * It reads the membership row inside the workspace transaction.
 */
import type { WorkspaceTransaction } from '@tidynotebook/core';
import { asRole } from '../identity-store/stored-values.ts';
import type { RepositoryContext } from './context.ts';

/** Builds the membership slice of the port over one open transaction. */
export function membershipRepository(
  context: Pick<RepositoryContext, 'client' | 'workspaceId'> &
    Partial<Pick<RepositoryContext, 'openingRole'>>,
): Pick<WorkspaceTransaction, 'role'> {
  const { client, openingRole, workspaceId } = context;
  return {
    async role() {
      const opened = openingRole?.take();
      if (opened !== undefined) return opened;
      const { rows } = await client.query(
        'select notesapp_member_role($1) as role',
        [workspaceId],
      );
      const role = rows[0]?.role ?? null;
      return role === null ? null : asRole(role);
    },
  };
}
