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
  TaskReturnResult,
  TaskWriteResult,
} from '@tidynotebook/core';
import { toProblem } from './problem.ts';
import {
  afterFailure,
  createPassFailures,
  isSpent,
  type FailedTries,
  type PassFailures,
} from './failed-tries.ts';
import { divideChanges, type DividedQueue } from './queue-order.ts';
import {
  type PushOutcome,
  type ServiceOutcome,
  type SyncContext,
} from './queue.ts';
import { sendUntilAnswer } from './send.ts';
import { lowestSeen } from './task-digest.ts';
import type { LostTask } from './task-returns.ts';

export type QueuedTaskCommand =
  | { operation: 'createTask'; body: CreateTaskInput }
  | { operation: 'emptyTaskTrash'; body: EmptyTaskTrashInput }
  | {
      operation: 'updateTask';
      taskId: string;
      body: UpdateTaskInput;
      /**
       * The description that the person changed. It stays on this device, and
       * says which lines a change that goes again must put in the newest one.
       */
      before?: string;
      /**
       * The description before the first change of it that waited at that time.
       * So the lines of `before` that a discarded change wrote are known.
       */
      start?: string;
    }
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
  /** When the answer came. An earlier version of the app wrote no time. */
  readonly acceptedAt?: string;
  /** Absent while the server never failed to process this command. */
  readonly failed?: FailedTries;
  /**
   * The mutation ID of the command that this one takes back. It waits for the
   * answer to that command, and is not sent when that command changed nothing.
   */
  readonly follows?: string;
  /**
   * The last revision whose value the person saw, for each field that the
   * command edits. Absent in a command of an earlier version of the app.
   */
  readonly seen?: Readonly<Partial<Record<string, number>>>;
  /** The earlier changes of the task that the screen of this one did not show. */
  readonly unseen?: readonly string[];
};

/** Whether an earlier version of the app raised the revision of a command. */
function isRaised(entry: TaskQueueEntry): boolean {
  const { body } = entry.command;
  const lowest = lowestSeen(entry);
  return (
    !entry.failed &&
    lowest !== undefined &&
    'seenRevision' in body &&
    body.seenRevision !== lowest
  );
}

export type TaskDirectoryMember = TaskMember & {
  readonly owner: boolean;
  readonly colorSlot?: number;
};

export type TaskAnswer =
  TaskWriteResult | { readonly taskIds: readonly string[] };
type AcceptedTaskAnswer = Exclude<TaskAnswer, { kind: 'refused' }>;

/** What the queue stores of an answer. */
export type SettledAnswer =
  | TaskAnswer
  | {
      kind: 'refused';
      reason: string;
      /** Tells that a command used up its tries and got no answer. */
      failed?: FailedTries;
    };

/** Whether a command stays in the queue and goes again after this answer. */
export type AskAgain = (
  entry: TaskQueueEntry,
  answer: SettledAnswer,
) => Promise<boolean>;
export type TaskQueueStore = {
  readMembers(
    accountId: string,
    workspaceId: string,
  ): Promise<readonly TaskDirectoryMember[]>;
  /** The to-dos whose newer state the server lost, until it answers. */
  lost(accountId: string, workspaceId: string): Promise<readonly LostTask[]>;
  /**
   * Stores what the server did with the `sent` to-dos. The waiting commands of
   * a to-do then name the revision that it has on the server.
   */
  settleLost(
    accountId: string,
    workspaceId: string,
    sent: readonly LostTask[],
    results: readonly TaskReturnResult[],
  ): Promise<void>;
  /**
   * Shows the state of the server in place of the one that it lost, because
   * this person cannot give it back. The device keeps the lost state.
   */
  showServed(accountId: string, workspaceId: string): Promise<void>;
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
  /**
   * Queues a command. `counted` names the waiting changes that its revision
   * counts, as the person saw the task. The queue takes each one out that gave
   * the task no revision after all.
   */
  enqueue(
    accountId: string,
    workspaceId: string,
    command: QueuedTaskCommand,
    follows?: string,
    counted?: readonly string[],
  ): Promise<void>;
  /**
   * Gives a command that follows another one the revision of the answer to
   * that one, and any other one the revision that the person saw. Answers
   * `null` when the command must not be sent now.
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
    answer: SettledAnswer,
  ): Promise<void>;
  /**
   * Makes a new request of a command that changed nothing, when the answer can
   * come from a server that lost the newer state of the to-do. The server
   * answers the old request the same way again. Answers whether it did that.
   */
  askAgain(
    accountId: string,
    workspaceId: string,
    entry: TaskQueueEntry,
    answer: SettledAnswer,
  ): Promise<boolean>;
  /** Records that the server failed to process one command. */
  noteFailedTry(
    accountId: string,
    workspaceId: string,
    entry: TaskQueueEntry,
    failed: FailedTries,
  ): Promise<void>;
  /**
   * Replaces a refused command, or drops it with its undo. A command that the
   * server failed to process can replace itself: the server can hold it, and
   * it answers the same request with the first result.
   */
  resolve(
    accountId: string,
    workspaceId: string,
    mutationId: string,
    replacement: QueuedTaskCommand | null,
    /** The waiting changes that the revision of the replacement includes. */
    counted?: readonly string[],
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
export function tasksOf(command: QueuedTaskCommand): readonly string[] {
  if (command.operation === 'createTask') return [command.body.id];
  if (command.operation === 'emptyTaskTrash')
    return command.body.entries.map((entry) => entry.taskId);
  return [command.taskId];
}

/**
 * Divides the queued commands.
 *
 * The later commands of a task wait behind one that failed, because each one
 * builds on the one before. That stays so after the last try, until the person
 * decides, and for a task whose creation was refused: the server has no such
 * task yet.
 */
function divideCommands(
  entries: readonly TaskQueueEntry[],
  failures: PassFailures,
  now: number,
): DividedQueue<TaskQueueEntry> {
  return divideChanges(
    entries
      .filter(
        ({ accepted, refusal, failed, command }) =>
          !accepted &&
          (refusal === null ||
            failed !== undefined ||
            command.operation === 'createTask'),
      )
      .map((entry) => ({
        entry,
        mutationId: entry.mutationId,
        targets: tasksOf(entry.command),
        failed: entry.failed,
        isRefused: entry.refusal !== null,
      })),
    failures,
    now,
  );
}

type TaskQueueWriter = Pick<
  TaskQueueStore,
  'list' | 'release' | 'settle' | 'noteFailedTry'
>;

/**
 * Sends the queued task commands in order. A command that the server fails to
 * process waits with the later commands of its task, and the others go.
 *
 * `isCut` can end the run between two commands. Each run sends at least one,
 * so it always comes to its end.
 */
export async function pushTaskQueue(
  store: TaskQueueWriter,
  accountId: string,
  workspaceId: string,
  send: TaskSender,
  ctx: SyncContext,
  confirmRead: () => Promise<PushOutcome>,
  failures: PassFailures = createPassFailures(),
  isCut: () => Promise<boolean> = () => Promise.resolve(false),
  asksAgain: AskAgain = () => Promise.resolve(false),
): Promise<PushOutcome> {
  const clock = ctx.clock ?? Date.now;
  const divide = async (): Promise<DividedQueue<TaskQueueEntry>> =>
    divideCommands(await store.list(accountId, workspaceId), failures, clock());
  /**
   * Sends one command. Answers `stop` when the account is locked, and `again`
   * when the server first needs the to-do of the command.
   */
  const submit = async (
    listed: TaskQueueEntry,
  ): Promise<PushOutcome | 'stop' | 'again'> => {
    const entry =
      listed.follows === undefined && !isRaised(listed)
        ? listed
        : await store.release(accountId, workspaceId, listed);
    if (entry === null) return 'done';
    const sent = await sendUntilAnswer(ctx, (signal) =>
      send(entry.command, signal),
    );
    if (sent.answer === null) {
      const { problem } = sent;
      failures.tried.add(entry.mutationId);
      return failures.failed(problem, (failure) => {
        const failed = afterFailure(entry.failed, failure, clock());
        return isSpent(failed)
          ? store.settle(accountId, workspaceId, entry, {
              kind: 'refused',
              reason: problem?.code ?? '',
              failed,
            })
          : store.noteFailedTry(accountId, workspaceId, entry, failed);
      });
    }
    const outcome = sent.answer;
    if (outcome.ok) {
      await failures.accepted();
      if (await asksAgain(entry, outcome.value)) return 'again';
      await store.settle(accountId, workspaceId, entry, outcome.value);
      return 'done';
    }
    const { status, code } = outcome.problem;
    if (status === 401) return 'paused';
    if (status === 403 || status === 404) {
      const access = await confirmRead();
      if (access !== 'done') return access;
    }
    if (status === 423 || code === 'account_locked') {
      ctx.announce({ kind: 'account-locked' });
      return 'stop';
    }
    const refusal = { kind: 'refused' as const, reason: code };
    if (status !== 403 && (await asksAgain(entry, refusal))) return 'again';
    await store.settle(accountId, workspaceId, entry, refusal);
    return 'done';
  };
  let pushed: PushOutcome = 'done';
  const passed = new Set<string>();
  for (;;) {
    const { clear, again } = await divide();
    const next = (entries: readonly TaskQueueEntry[]) =>
      entries.filter(({ mutationId }) => !passed.has(mutationId));
    const first = next(clear);
    const run = first.length > 0 ? first : next(again).slice(0, 1);
    if (run.length === 0) return pushed;
    const changed = new Set<string>();
    for (const entry of run) {
      const tasks = tasksOf(entry.command);
      // An answer can change the later commands of its task in the store.
      if (tasks.some((task) => changed.has(task))) break;
      if (passed.size > 0 && (await isCut())) return pushed;
      for (const task of tasks) changed.add(task);
      passed.add(entry.mutationId);
      const sent = await submit(entry);
      if (sent === 'done') continue;
      if (sent === 'stop') return 'done';
      if (sent === 'again') return pushed;
      if (sent !== 'held') return sent;
      pushed = 'held';
      break;
    }
  }
}
