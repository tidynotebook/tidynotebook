import {
  completeTask,
  createTask,
  emptyTaskTrash,
  purgeTask,
  reopenTask,
  restoreTask,
  trashTask,
  updateTask,
  type CompleteTaskInput,
  type CreateTaskInput,
  type EmptyTaskTrashInput,
  type PurgeTaskInput,
  type ReopenTaskInput,
  type RestoreTaskInput,
  type TrashTaskInput,
  type UpdateTaskInput,
} from '@tidynotebook/api-client';
import type {
  Task,
  TaskCompletion,
  TaskMember,
  TaskWriteResult,
} from '@tidynotebook/core';
import { toProblem } from './problem.ts';
import {
  afterFailure,
  createPassFailures,
  isDue,
  isSpent,
  type FailedTries,
  type PassFailures,
} from './failed-tries.ts';
import {
  sendUntilAnswer,
  type PushOutcome,
  type ServiceOutcome,
  type SyncContext,
} from './queue.ts';

export type QueuedTaskCommand =
  | { operation: 'createTask'; body: CreateTaskInput }
  | { operation: 'emptyTaskTrash'; body: EmptyTaskTrashInput }
  | { operation: 'updateTask'; taskId: string; body: UpdateTaskInput }
  | { operation: 'completeTask'; taskId: string; body: CompleteTaskInput }
  | { operation: 'reopenTask'; taskId: string; body: ReopenTaskInput }
  | { operation: 'restoreTask'; taskId: string; body: RestoreTaskInput }
  | { operation: 'trashTask'; taskId: string; body: TrashTaskInput }
  | { operation: 'purgeTask'; taskId: string; body: PurgeTaskInput };

export type TaskQueueEntry = {
  readonly sequence: number;
  readonly mutationId: string;
  readonly command: QueuedTaskCommand;
  readonly createdAt?: string;
  readonly digest: string;
  readonly refusal: string | null;
  readonly conflicts: readonly string[];
  readonly accepted?: AcceptedTaskAnswer;
  /** Absent while the server never failed to process this command. */
  readonly failed?: FailedTries;
};

export type TaskDirectoryMember = TaskMember & {
  readonly owner: boolean;
  readonly colorSlot?: number;
};

export type TaskAnswer =
  TaskWriteResult | { readonly taskIds: readonly string[] };
type AcceptedTaskAnswer = Exclude<TaskAnswer, { kind: 'refused' }>;
export type TaskQueueStore = {
  readMembers(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly TaskDirectoryMember[]>;
  cacheMembers(
    accountId: string,
    workspaceId: string,
    members: readonly TaskDirectoryMember[],
  ): Promise<void>;
  readList(
    accountId: string,
    workspaceId: string,
    list: string,
  ): Promise<readonly Task[]>;
  cacheList(
    accountId: string,
    workspaceId: string,
    list: string,
    tasks: readonly Task[],
    startCursor: string | null,
  ): Promise<void>;
  /**
   * Keeps every open task of a workspace whose first sync has not finished,
   * in place of the tasks of an earlier call. A finished sync holds newer
   * tasks, so the call then changes nothing.
   */
  cacheOpenTasks(
    accountId: string,
    workspaceId: string,
    tasks: readonly Task[],
  ): Promise<void>;
  list(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly TaskQueueEntry[]>;
  read(
    accountId: string,
    workspaceId: string,
  ): Promise<{
    tasks: readonly Task[];
    completions: readonly TaskCompletion[];
  }>;
  readView(
    accountId: string,
    workspaceId: string,
    list?: string,
  ): Promise<{
    tasks: readonly Task[];
    completions: readonly TaskCompletion[];
    queue: readonly TaskQueueEntry[];
    /**
     * Where the tasks come from: `none` before the first answer of the
     * server, `open` when only the open tasks arrived, and `synced` after the
     * first sync.
     */
    source: 'none' | 'open' | 'synced';
  }>;
  enqueue(
    accountId: string,
    workspaceId: string,
    command: QueuedTaskCommand,
  ): Promise<void>;
  settle(
    accountId: string,
    workspaceId: string,
    entry: TaskQueueEntry,
    answer: TaskAnswer | { kind: 'refused'; reason: string },
  ): Promise<void>;
  /** Records that the server failed to process one command. */
  noteFailedTry(
    accountId: string,
    workspaceId: string,
    entry: TaskQueueEntry,
    failed: FailedTries,
  ): Promise<void>;
  /** Replaces a refused command in its place in the queue, or drops it. */
  resolve(
    accountId: string,
    workspaceId: string,
    mutationId: string,
    replacement: QueuedTaskCommand | null,
  ): Promise<void>;
};

export type TaskSender = (
  command: QueuedTaskCommand,
  signal: AbortSignal,
) => Promise<ServiceOutcome<TaskAnswer>>;
export function createTaskSender(
  workspaceId: string,
  headers: () => Record<string, string>,
): TaskSender {
  return async (command, signal) => {
    const options = { headers: headers(), signal, path: { workspaceId } };
    const path = {
      workspaceId,
      taskId: 'taskId' in command ? command.taskId : '',
    };
    const send = () => {
      switch (command.operation) {
        case 'createTask':
          return createTask({ ...options, body: command.body });
        case 'emptyTaskTrash':
          return emptyTaskTrash({ ...options, body: command.body });
        case 'updateTask':
          return updateTask({ ...options, path, body: command.body });
        case 'completeTask':
          return completeTask({ ...options, path, body: command.body });
        case 'reopenTask':
          return reopenTask({ ...options, path, body: command.body });
        case 'trashTask':
          return trashTask({ ...options, path, body: command.body });
        case 'purgeTask':
          return purgeTask({ ...options, path, body: command.body });
        case 'restoreTask':
          return restoreTask({ ...options, path, body: command.body });
      }
    };
    const sent = await send();
    return sent.data !== undefined && sent.error === undefined
      ? { ok: true, value: sent.data }
      : { ok: false, problem: toProblem(sent.error, sent.response) };
  };
}

/** The tasks that one command changes. */
function tasksOf(command: QueuedTaskCommand): readonly string[] {
  if (command.operation === 'createTask') return [command.body.id];
  if (command.operation === 'emptyTaskTrash')
    return command.body.entries.map((entry) => entry.taskId);
  return [command.taskId];
}

/**
 * Sends the queued task commands in order.
 *
 * A command that the server fails to process waits, and the later commands of
 * its task wait behind it, because each one builds on the one before. The
 * commands of a task whose creation needs the person wait as well: the server
 * has no such task yet.
 */
export async function pushTaskQueue(
  store: Pick<TaskQueueStore, 'list' | 'settle' | 'noteFailedTry'>,
  accountId: string,
  workspaceId: string,
  send: TaskSender,
  ctx: SyncContext,
  confirmRead: () => Promise<PushOutcome>,
  failures: PassFailures = createPassFailures(),
): Promise<PushOutcome> {
  const clock = ctx.clock ?? Date.now;
  const held = new Set<string>();
  let pushed: PushOutcome = 'done';
  const refuse = (entry: TaskQueueEntry, reason: string): Promise<void> =>
    store.settle(accountId, workspaceId, entry, { kind: 'refused', reason });
  for (const entry of await store.list(accountId, workspaceId)) {
    if (entry.accepted) continue;
    const tasks = tasksOf(entry.command);
    const hold = (): void => {
      for (const task of tasks) held.add(task);
    };
    if (entry.refusal !== null) {
      if (entry.command.operation === 'createTask') hold();
      continue;
    }
    if (tasks.some((task) => held.has(task)) || !isDue(entry.failed, clock())) {
      hold();
      continue;
    }
    const sent = await sendUntilAnswer(ctx, (signal) =>
      send(entry.command, signal),
    );
    if (sent.answer === null) {
      const { problem } = sent;
      const next = await failures.failed(problem, () => {
        const failed = afterFailure(entry.failed, clock());
        return isSpent(failed)
          ? refuse(entry, problem?.code ?? '')
          : store.noteFailedTry(accountId, workspaceId, entry, failed);
      });
      if (next === 'deferred') return next;
      hold();
      pushed = 'held';
      continue;
    }
    const outcome = sent.answer;
    if (outcome.ok) {
      await failures.accepted();
      await store.settle(accountId, workspaceId, entry, outcome.value);
      continue;
    }
    const { status, code } = outcome.problem;
    if (status === 401) return 'paused';
    if (status === 403 || status === 404) {
      const access = await confirmRead();
      if (access !== 'done') return access;
    }
    if (status === 423 || code === 'account_locked') {
      ctx.announce({ kind: 'account-locked' });
      return 'done';
    }
    await refuse(entry, code);
    if (entry.command.operation === 'createTask') hold();
  }
  return pushed;
}
