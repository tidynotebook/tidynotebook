/**
 * The erase job of deleted workspaces.
 *
 * It runs each minute under its advisory lock, so a delete request is
 * erased soon after it commits, and one process erases at a time. The log
 * carries the queue size and age, never a workspace identifier or an error
 * message.
 */
import {
  runWorkspaceErasure,
  type WorkspaceErasureStore,
} from '@notesapp/core';
import type { Logger } from '@notesapp/logging';

/** How often the job looks at the queue. */
export const workspaceErasureIntervalMs = 60 * 1000;

export function createWorkspaceErasure(
  store: WorkspaceErasureStore,
  logger: Logger,
): () => Promise<void> {
  return () =>
    runWorkspaceErasure(store, {
      // An empty queue reports age zero, so the age alert sees the job run.
      queue: (queued, oldestAgeSeconds) => {
        logger.emit('workspace.erasure.queue', { queued, oldestAgeSeconds });
      },
      overdue: (oldestAgeSeconds, boundSeconds) => {
        logger.emit('workspace.erasure.overdue', {
          oldestAgeSeconds,
          boundSeconds,
        });
      },
      failed: (errorClass, attempts) => {
        logger.emit('workspace.erasure.failed', { errorClass, attempts });
      },
    });
}
