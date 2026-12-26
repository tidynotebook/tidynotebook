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
} from '@tidynotebook/core';
import type { Logger } from '@tidynotebook/logging';

/** How often the job looks at the queue. */
export const workspaceErasureIntervalMs = 60 * 1000;

/**
 * A run whose batch failed. The batch failure is already in
 * `workspace.erasure.failed`, so the error names no workspace and no cause.
 */
export class WorkspaceErasureFailedError extends Error {
  override readonly name = 'WorkspaceErasureFailedError';
  /** Whether the batch met an outage of the database. */
  readonly outage: boolean;
  constructor(outage: boolean) {
    super('An erase batch failed.');
    this.outage = outage;
  }
}

export function createWorkspaceErasure(
  store: WorkspaceErasureStore,
  logger: Logger,
): () => Promise<void> {
  return async () => {
    let outage = false;
    const outcome = await runWorkspaceErasure(store, {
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
        outage = /:(?:unavailable|capacity|timeout)$/.test(errorClass);
        logger.emit('workspace.erasure.failed', { errorClass, attempts });
      },
    });
    // The maintenance run then reports a failure and no completion.
    if (outcome === 'failed') throw new WorkspaceErasureFailedError(outage);
  };
}
