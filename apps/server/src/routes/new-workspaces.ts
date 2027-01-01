/** Handlers that make a workspace, or make a lost one again. */
import { randomUUID } from 'node:crypto';
import {
  createWorkspace,
  fail,
  readWorkspaceAccess,
  remakeWorkspace,
  type Result,
  type WorkspaceAdminStore,
  type WorkspaceSummary,
} from '@tidynotebook/core';
import { WorkspaceUnavailableError } from '@tidynotebook/storage-server';
import { requireActor } from '../auth/actor.ts';
import { ForbiddenError, unwrapDomain } from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { readProperty } from '../values.ts';
import { readParameter, readString, unwrap } from './accounts.ts';

const jsonMediaType = 'application/json';

export function workspaceBody(
  summary: WorkspaceSummary,
): Record<string, unknown> {
  return {
    workspaceId: summary.workspaceId,
    name: summary.name,
    role: summary.role,
    personal: summary.personal,
    ...(summary.memberCount === undefined
      ? {}
      : { memberCount: summary.memberCount }),
    ...(summary.ownerAccountId === undefined
      ? {}
      : { ownerAccountId: summary.ownerAccountId }),
    ...(summary.ownerName === undefined
      ? {}
      : { ownerName: summary.ownerName }),
    ...(summary.icon === undefined ? {} : { icon: summary.icon }),
  };
}

/** The answer when a deletion ends before the new workspace is read. */
function deletedMeanwhile(error: unknown): Result<never> {
  if (error instanceof WorkspaceUnavailableError)
    return fail('workspace_deleted');
  throw error;
}

/** Builds the handlers of new and lost workspaces. */
export function createNewWorkspaceHandlers(
  store: WorkspaceAdminStore,
): HandlerMap {
  return {
    createWorkspace: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const name = readString(request.body, 'name');
      const workspaceId = readProperty(request.body, 'workspaceId');
      if (typeof workspaceId === 'string') {
        if (resolved.sessionId === null)
          throw new ForbiddenError(
            'Only the app can make a workspace again. Leave out workspaceId.',
          );
        const { made, workspace } = unwrapDomain(
          await remakeWorkspace(store, resolved.actor, {
            workspaceId,
            name,
          }).catch(deletedMeanwhile),
        );
        return {
          status: made ? 201 : 200,
          mediaType: jsonMediaType,
          body: workspaceBody(workspace),
        };
      }
      const created = unwrap(
        await createWorkspace(store, resolved.actor, {
          workspaceId: randomUUID(),
          name,
        }),
      );
      return {
        status: 201,
        mediaType: jsonMediaType,
        body: workspaceBody(created),
      };
    },

    readWorkspaceAccess: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const workspaceId = readParameter(request, 'workspaceId');
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: {
          workspaceId,
          access: await readWorkspaceAccess(store, resolved.actor, workspaceId),
        },
      };
    },
  };
}
