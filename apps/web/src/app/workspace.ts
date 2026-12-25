import { useContext } from 'react';
import type { Workspace } from '@tidynotebook/api-client';
import {
  type WorkspaceState,
  type WorkspaceValue,
  WorkspaceContext,
} from './workspace-context.ts';

/**
 * Reads the workspaces of the signed-in account.
 *
 * Every screen that needs a workspace reads it here. The list operation runs
 * once for the session instead of once for every screen that mounts.
 */
export function useWorkspace(): WorkspaceValue {
  return useContext(WorkspaceContext);
}

export function useWorkspaceRole(
  workspaceId: string,
): Workspace['role'] | undefined {
  return roleIn(useWorkspace().state, workspaceId);
}

function roleIn(
  state: WorkspaceState,
  workspaceId: string,
): Workspace['role'] | undefined {
  return state.status === 'ready'
    ? state.workspaces.find(
        (workspace) => workspace.workspaceId === workspaceId,
      )?.role
    : undefined;
}

/**
 * Whether this person can publish in the workspace. While the role is not
 * known, as in the first moment, the answer is yes, so no control jumps in.
 */
export function useMayPublish(workspaceId: string): boolean {
  const role = useWorkspaceRole(workspaceId);
  return role !== 'editor' && role !== 'viewer';
}

/** Whether the person can write in the workspace, when this tab knows it. */
export function writeAccessIn(
  state: WorkspaceState,
  workspaceId: string | null,
): boolean | undefined {
  const role = roleIn(state, workspaceId ?? '');
  return role && role !== 'viewer';
}

/** Whether the person can write in the workspace, as far as this tab knows. */
export const mayWriteIn = (
  state: WorkspaceState,
  workspaceId: string | null,
): boolean => writeAccessIn(state, workspaceId) === true;
