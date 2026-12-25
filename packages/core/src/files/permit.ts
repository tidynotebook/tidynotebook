/**
 * The read check that every read use case of a workspace passes.
 *
 * A read passes two checks: the current role of the account in the
 * workspace, and the verified grants of the transport. Both must permit the
 * `read` action. One function holds the pair, so a use case cannot check one
 * of them and forget the other.
 */
import { authorize, type Actor } from '../identity/actor.ts';
import { fail, type Result } from './model.ts';
import type { TransactOptions, WorkspaceTransaction } from './ports.ts';

/**
 * The transaction of a read that uses more than one statement.
 *
 * `readOnly` alone takes no workspace lock, so a save can commit between two
 * statements. The head of a note could then come with the document of a later
 * revision, and a sync page could answer a high-water cursor past a change
 * that it does not hold. Repeatable read gives all statements one view.
 */
export const stableRead = {
  readOnly: true,
  isolation: 'repeatable-read',
} as const satisfies TransactOptions;

/** Checks that the actor may read this workspace. */
export async function permitRead(
  tx: Pick<WorkspaceTransaction, 'role'>,
  actor: Actor,
  workspaceId: string,
): Promise<Result<void>> {
  const role = await tx.role();
  if (role === null) return fail('forbidden');
  return authorize(actor, workspaceId, role, 'read');
}

/**
 * Checks that the actor may change the settings that they keep in this
 * workspace. These settings say where new notes go and what they start with.
 * A viewer makes no notes, and the row policies refuse the change.
 */
export async function permitOwnSettings(
  tx: Pick<WorkspaceTransaction, 'role'>,
  actor: Actor,
  workspaceId: string,
): Promise<Result<void>> {
  const permitted = await permitRead(tx, actor, workspaceId);
  if (permitted.ok && (await tx.role()) === 'viewer') return fail('forbidden');
  return permitted;
}
