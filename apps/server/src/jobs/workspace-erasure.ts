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

/**
 * One timer tick of the erase job. `runExclusive` answers whether this
 * process took the job lock. Only the process that ran reports the run, so
 * the completion record of the job stays a liveness signal.
 */
export async function runWorkspaceErasureTick(
  runExclusive: (run: () => Promise<void>) => Promise<boolean>,
  erase: () => Promise<void>,
  logger: Logger,
  stopped: () => boolean,
): Promise<void> {
  const started = performance.now();
  try {
    const ran = await runExclusive(async () => {
      if (!stopped()) await erase();
    });
    if (!ran) return;
    logger.emit('maintenance.completed', {
      job: 'workspace-erasure',
      durationMs: Math.round(performance.now() - started),
    });
  } catch {
    logger.emit('maintenance.failed', { job: 'workspace-erasure' });
  }
}
