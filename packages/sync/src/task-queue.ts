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
  sendWithRetry,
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
  /**
   * The mutation ID of the command that this one takes back. It waits for the
   * answer to that command, and is not sent when that command changed nothing.
   */
  readonly follows?: string;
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
    follows?: string,
  ): Promise<void>;
  /**
   * Gives a command that follows another one the revision of the answer to
   * that one. Answers `null` when the command must not be sent now.
   */
  release(
    accountId: string,
    workspaceId: string,
    entry: TaskQueueEntry,
  ): Promise<TaskQueueEntry | null>;
  settle(
    accountId: string,
    workspaceId: string,
    entry: TaskQueueEntry,
    answer: TaskAnswer | { kind: 'refused'; reason: string },
  ): Promise<void>;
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

export async function pushTaskQueue(
  store: Pick<TaskQueueStore, 'list' | 'release' | 'settle'>,
  accountId: string,
  workspaceId: string,
  send: TaskSender,
  ctx: SyncContext,
  confirmRead: () => Promise<PushOutcome>,
): Promise<PushOutcome> {
  const entries = await store.list(accountId, workspaceId);
  for (const listed of entries) {
    if (listed.refusal !== null || listed.accepted) continue;
    const entry =
      listed.follows === undefined
        ? listed
        : await store.release(accountId, workspaceId, listed);
    if (!entry) continue;
    const outcome = await sendWithRetry(ctx, (signal) =>
      send(entry.command, signal),
    );
    if (!outcome) return 'deferred';
    if (outcome.ok) {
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
    await store.settle(accountId, workspaceId, entry, {
      kind: 'refused',
      reason: code,
    });
  }
  return 'done';
}
