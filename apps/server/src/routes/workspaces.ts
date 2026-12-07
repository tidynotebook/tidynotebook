/**
 * Handlers of workspace operations.
 *
 * A workspace that the actor cannot see answers 404, because storage cannot
 * tell a missing workspace from a hidden one and must not try: the answer
 * would disclose that the workspace exists.
 */
import { randomUUID } from 'node:crypto';
import type { WorkspaceAdminStore, WorkspaceSummary } from '@notesapp/core';
import {
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  updateWorkspace,
} from '@notesapp/core';
import { WorkspaceUnavailableError } from '@notesapp/storage-server';
import type { AttachmentStore } from '@notesapp/storage-server';
import { requireActor } from '../auth/actor.ts';
import {
  drainArchiveDeletes,
  queueRemovedWorkspaceIntakes,
} from '../jobs/object-cleanup.ts';
import { readParameter, readString, unwrap } from './accounts.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { NotFoundError, RequestContractError } from '../plugins/problem.ts';
import { readProperty } from '../values.ts';
import type { ArchiveJobs } from './archive-jobs.ts';
import {
  decodeWorkspaceCursor,
  encodeWorkspaceCursor,
} from '../workspace-cursor.ts';

const jsonMediaType = 'application/json';

/**
 * Runs a workspace use case and maps a hidden workspace to 404.
 *
 * The store throws when the workspace does not exist or the actor is not a
 * member, and both answers must look the same from outside.
 */
async function inWorkspace<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof WorkspaceUnavailableError) throw new NotFoundError();
    throw error;
  }
}

function workspaceBody(summary: WorkspaceSummary): Record<string, unknown> {
  return {
    workspaceId: summary.workspaceId,
    name: summary.name,
    role: summary.role,
    personal: summary.personal,
    ...(summary.memberCount === undefined
      ? {}
      : { memberCount: summary.memberCount }),
  };
}

/** Builds the workspace handlers. */
export function createWorkspaceHandlers(
  store: WorkspaceAdminStore,
  attachments?: AttachmentStore,
  archiveJobs?: ArchiveJobs,
): HandlerMap {
  return {
    listWorkspaces: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const cursor = readProperty(request.query, 'cursor');
      const limit = readProperty(request.query, 'limit');
      const after =
        typeof cursor === 'string' ? decodeWorkspaceCursor(cursor) : null;
      if (typeof cursor === 'string' && after === null)
        throw new RequestContractError('query', [
          {
            path: '/cursor',
            message: 'The cursor does not name a workspace position.',
          },
        ]);
      const { workspaces, next } = unwrap(
        await listWorkspaces(
          store,
          resolved.actor,
          after,
          typeof limit === 'number' ? limit : null,
        ),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: {
          workspaces: workspaces.map(workspaceBody),
          nextCursor: next === null ? null : encodeWorkspaceCursor(next),
        },
      };
    },

    createWorkspace: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const created = unwrap(
        await createWorkspace(store, resolved.actor, {
          workspaceId: randomUUID(),
          name: readString(request.body, 'name'),
        }),
      );
      return {
        status: 201,
        mediaType: jsonMediaType,
        body: workspaceBody(created),
      };
    },

    updateWorkspace: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const updated = unwrap(
        await inWorkspace(() =>
          updateWorkspace(
            store,
            resolved.actor,
            readParameter(request, 'workspaceId'),
            readString(request.body, 'name'),
          ),
        ),
      );
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: workspaceBody(updated),
      };
    },

    deleteWorkspace: async (request): Promise<HandlerResult> => {
      const resolved = requireActor(request);
      const workspaceId = readParameter(request, 'workspaceId');
      const formerMembers = unwrap(
        await inWorkspace(() =>
          deleteWorkspace(store, resolved.actor, workspaceId),
        ),
      );
      if (attachments && archiveJobs) {
        const reportFailure = () =>
          request.log.warn(
            'The server could not remove queued archive objects after workspace deletion.',
          );
        const budgetMs = 2_000;
        const expiresAt = performance.now() + budgetMs;
        const signal = AbortSignal.timeout(budgetMs);
        const maxEntries = 16;
        const { objects } = attachments;
        // The workspace is gone. A repeat of a delete for its intake keys is safe.
        const ran = await archiveJobs
          .runObjectCleanup(
            async () => {
              const drain = () =>
                drainArchiveDeletes(objects, archiveJobs, {
                  now: new Date(),
                  budgetMs,
                  deadline: expiresAt,
                  signal,
                  maxEntries,
                  workspaceId,
                  reportFailure,
                });
              await drain();
              if (
                objects.kind === 's3' &&
                !signal.aborted &&
                (await queueRemovedWorkspaceIntakes(
                  objects,
                  archiveJobs,
                  workspaceId,
                  formerMembers,
                  maxEntries,
                  { signal, expiresAt },
                ))
              )
                await drain();
            },
            workspaceId,
            signal,
          )
          .catch(() => false);
        if (!ran) reportFailure();
      }
      return {
        status: 200,
        mediaType: jsonMediaType,
        body: { removed: true },
      };
    },
  };
}
