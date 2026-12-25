import { syncProtocolVersion } from '@tidynotebook/core';
import { createPassFailures } from './failed-tries.ts';
import type { LocalStore } from './local-port.ts';
import { divideQueue } from './queue-order.ts';
import {
  pushQueue,
  type PullChanges,
  type PushOutcome,
  type QueueNetwork,
  type SyncContext,
} from './queue.ts';
import { pushTaskQueue, type TaskSender } from './task-queue.ts';

/**
 * Sends the queued saves, then the queued task commands.
 *
 * Each task command is a request of its own, so many of them take a long time
 * after a day with no connection. A save that comes in that time goes after
 * the command that runs, and not after the last one.
 */
export async function pushChanges(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  operations: QueueNetwork & { readonly sendTask?: TaskSender },
  ctx: SyncContext,
  pull: PullChanges,
  confirmRead: PullChanges,
): Promise<PushOutcome> {
  const failures = createPassFailures();
  const nextSave = async (): Promise<string | undefined> => {
    const { clear, again } = divideQueue(
      await local.pending(accountId, workspaceId),
      failures,
      (ctx.clock ?? Date.now)(),
    );
    return (clear[0] ?? again[0])?.input.mutationId;
  };
  let pushed: PushOutcome = 'done';
  for (;;) {
    const first = await nextSave();
    const saves = await pushQueue(
      local,
      accountId,
      workspaceId,
      operations,
      ctx,
      pull,
      failures,
    );
    const isFull = failures.nextQueue();
    if (
      (saves !== 'done' && saves !== 'held' && !isFull) ||
      operations.sendTask === undefined ||
      syncProtocolVersion < 2
    )
      return saves;
    if (saves !== 'done') pushed = saves;
    // A save that the push left at its place must not cut the tasks again.
    const left = await nextSave();
    let isCut = false;
    const tasks = await pushTaskQueue(
      local.tasks,
      accountId,
      workspaceId,
      operations.sendTask,
      ctx,
      confirmRead,
      failures,
      async () => {
        const next = await nextSave();
        isCut = next !== undefined && (next !== left || next !== first);
        return isCut;
      },
    );
    if (tasks !== 'done') pushed = tasks;
    if (!isCut) return pushed;
    failures.nextQueue();
  }
}
