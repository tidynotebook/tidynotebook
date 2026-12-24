/**
 * The order of the writes of one workspace in this process.
 *
 * The workspace lock of the database lets only one write of a workspace run.
 * A write that waits for that lock holds a connection, so the waiting writes
 * of one workspace could take the whole pool from every other request. Here
 * they wait before they take a connection. The lock stays the order between
 * processes.
 */
import { OperationalError } from '@tidynotebook/core';
import { databaseWorkloads } from '../database-workloads.ts';

/** A write waits here as long as it can wait for the lock of the database. */
const longestWaitMs = databaseWorkloads.workspaceLock.lockTimeoutMs;

/** The waiting writes of each workspace that has a write now. */
const lines = new Map<string, Set<() => void>>();

function endTurn(workspaceId: string): void {
  const line = lines.get(workspaceId);
  const [next] = line ?? [];
  if (line === undefined || next === undefined) {
    lines.delete(workspaceId);
    return;
  }
  line.delete(next);
  next();
}

/**
 * Waits until no earlier write of the workspace runs in this process, and
 * gives the end of the turn. The caller must call it one time.
 */
export async function writeTurn(
  workspaceId: string,
  waitMs: number = longestWaitMs,
): Promise<() => void> {
  const end = () => {
    endTurn(workspaceId);
  };
  const line = lines.get(workspaceId);
  if (line === undefined) {
    lines.set(workspaceId, new Set());
    return end;
  }
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  line.add(resolve);
  const timer = setTimeout(() => {
    line.delete(resolve);
    reject(
      new OperationalError(
        'capacity',
        'Tidy Notebook: the earlier writes of the workspace took too long.',
      ),
    );
  }, waitMs);
  try {
    await promise;
  } finally {
    clearTimeout(timer);
  }
  return end;
}
