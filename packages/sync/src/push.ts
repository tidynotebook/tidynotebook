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
import { readHistory, type SnapshotNetwork } from './snapshot.ts';
import {
  pushTaskQueue,
  tasksOf,
  type AskAgain,
  type TaskQueueStore,
  type TaskSender,
} from './task-queue.ts';
import {
  hasCommandToSend,
  returnLostTasks,
  type TaskReturnRun,
} from './task-returns.ts';

type PushNetwork = QueueNetwork &
  SnapshotNetwork & { readonly sendTask?: TaskSender };

/**
 * Finds the to-dos that the server lost and gives them back. A waiting command
 * first waits until the device read the feed again after a lost connection. A
 * restored server could else refuse the command, or take it for an old state.
 */
async function prepareTasks(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  network: PushNetwork,
  ctx: SyncContext,
  confirmRead: PullChanges,
  saveWaits: () => Promise<boolean>,
): Promise<TaskReturnRun> {
  if (network.returnTasks === undefined || ctx.history === undefined)
    return { outcome: 'done', held: new Set() };
  if (
    ctx.history.isUnchecked &&
    (await hasCommandToSend(local, accountId, workspaceId))
  ) {
    const outcome = await readHistory(
      local,
      accountId,
      workspaceId,
      network,
      ctx,
      saveWaits,
    );
    if (outcome !== 'done') return { outcome, held: new Set() };
  }
  return returnLostTasks(
    local,
    accountId,
    workspaceId,
    network.returnTasks,
    ctx,
    confirmRead,
  );
}

/** The queue without the commands of the `held` to-dos. */
const queueWithout = (
  tasks: TaskQueueStore,
  held: ReadonlySet<string>,
): Pick<TaskQueueStore, 'list' | 'release' | 'settle' | 'noteFailedTry'> => ({
  list: async (...place) =>
    (await tasks.list(...place)).filter(
      ({ command }) => !tasksOf(command).some((id) => held.has(id)),
    ),
  release: (...args) => tasks.release(...args),
  settle: (...args) => tasks.settle(...args),
  noteFailedTry: (...args) => tasks.noteFailedTry(...args),
});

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
  operations: PushNetwork,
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
  const asked = new Set<string>();
  let isAskedAgain = false;
  /**
   * Whether a command must go again, because a server that lost the to-do can
   * have given its answer. The feed is read before that, so the server first
   * gets the to-do back. Each command goes again one time in a pass.
   */
  const asksAgain: AskAgain = async (entry, answer) => {
    const { history } = ctx;
    if (
      history === undefined ||
      operations.returnTasks === undefined ||
      asked.has(entry.mutationId) ||
      !('kind' in answer) ||
      (answer.kind !== 'refused' && answer.kind !== 'unchanged') ||
      !(await local.tasks.askAgain(accountId, workspaceId, entry, answer))
    )
      return false;
    asked.add(entry.mutationId);
    history.isUnchecked = true;
    isAskedAgain = true;
    return true;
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
    const { outcome, held } = await prepareTasks(
      local,
      accountId,
      workspaceId,
      operations,
      ctx,
      confirmRead,
      async () => {
        const next = await nextSave();
        return next !== undefined && next !== left;
      },
    );
    if (outcome !== 'done') {
      pushed = outcome;
      // The commands of the other to-dos can still go.
      if (outcome !== 'held' || held.size === 0) return pushed;
    }
    let isCut = false;
    const tasks = await pushTaskQueue(
      held.size === 0 ? local.tasks : queueWithout(local.tasks, held),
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
      asksAgain,
    );
    if (tasks !== 'done') pushed = tasks;
    if (!isCut && !isAskedAgain) return pushed;
    isAskedAgain = false;
    failures.nextQueue();
  }
}
