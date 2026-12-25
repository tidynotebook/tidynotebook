/**
 * The workspaces that a server lost when its database came back from an older
 * backup, while a device still holds them.
 */
import { fail, ok, type Result } from '../files/model.ts';
import type { Actor } from '../identity/actor.ts';
import { customIconPart } from './icon.ts';
import type { WorkspaceAdminStore, WorkspaceSummary } from './ports.ts';

/**
 * What became of a request to make a workspace again. It is `yours` when the
 * account already owns it, `deleted` when the account deleted it, and `taken`
 * when the identifier has a trace of another workspace.
 */
export const remadeWorkspaces = ['made', 'yours', 'deleted', 'taken'] as const;
export type RemadeWorkspace = (typeof remadeWorkspaces)[number];

/**
 * How an account stands to one workspace. It is `unknown` when the server has
 * no record of an access, which is also the answer for a workspace of others.
 */
export const workspaceAccesses = [
  'member',
  'deleted',
  'removed',
  'unknown',
] as const;
export type WorkspaceAccess = (typeof workspaceAccesses)[number];

/**
 * Makes a workspace of the account again after the server came back from a
 * backup that does not hold it.
 *
 * The device that still holds the workspace names its identifier, so every note
 * and link in it keeps its own. Two devices can ask, and the second one gets
 * the workspace that the first one made.
 */
export async function remakeWorkspace(
  store: WorkspaceAdminStore,
  actor: Actor,
  input: { readonly workspaceId: string; readonly name: string },
): Promise<Result<{ made: boolean; workspace: WorkspaceSummary }>> {
  const outcome = await store.account(actor, async (tx) => {
    const remade = await tx.remakeWorkspace(input);
    if (remade === 'made')
      await tx.recordMembershipChange(input.workspaceId, {
        accountId: actor.accountId,
        removed: false,
      });
    return remade;
  });
  if (outcome === 'deleted') return fail('workspace_deleted');
  if (outcome === 'taken') return fail('workspace_id_taken');
  return store.workspace(actor, input.workspaceId, async (tx) => {
    const described = await tx.describe();
    const role = await tx.role();
    // Another device of the owner can delete it between the two transactions.
    if (role === null || described === null) return fail('workspace_deleted');
    if (role !== 'owner') return fail('forbidden');
    return ok({
      made: outcome === 'made',
      workspace: {
        workspaceId: input.workspaceId,
        name: described.name,
        role: 'owner' as const,
        personal: described.personal,
        ...customIconPart(described.icon),
      },
    });
  });
}

/** How the account stands to one workspace that it may have lost. */
export function readWorkspaceAccess(
  store: WorkspaceAdminStore,
  actor: Actor,
  workspaceId: string,
): Promise<WorkspaceAccess> {
  return store.account(actor, (tx) => tx.workspaceAccess(workspaceId));
}
