import { syncProtocolVersion } from '@tidynotebook/core';
import { createPassFailures } from './failed-tries.ts';
import type { LocalStore } from './local-port.ts';
import {
  pushQueue,
  type PullChanges,
  type PushOutcome,
  type QueueNetwork,
  type SyncContext,
} from './queue.ts';
import { pushTaskQueue, type TaskSender } from './task-queue.ts';

/** Sends the queued saves, then the queued task commands. */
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
  const tasks = await pushTaskQueue(
    local.tasks,
    accountId,
    workspaceId,
    operations.sendTask,
    ctx,
    confirmRead,
    failures,
  );
  return tasks === 'done' ? saves : tasks;
}
