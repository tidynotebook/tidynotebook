/**
 * Gives to-dos back to a server that lost their newer state.
 *
 * The to-dos go before the waiting commands, because a command can need a
 * to-do that the server does not have. The commands of a to-do that did not go
 * back wait, and the others go.
 */
import { returnTasks, type ReturnTasksData } from '@tidynotebook/api-client';
import {
  returnedCompletionLimit as completionLimit,
  taskReturnLimit,
  type RepeatRule,
  type Task,
  type TaskCompletion,
  type TaskReturnResult,
} from '@tidynotebook/core';
import { isServerFailure } from './failed-tries.ts';
import type { LocalStore } from './local-port.ts';
import { toProblem } from './problem.ts';
import { routeNotFoundCode } from './protocol.ts';
import type {
  PullChanges,
  Problem,
  PushOutcome,
  ServiceOutcome,
  SyncContext,
} from './queue.ts';
import { sendUntilAnswer } from './send.ts';
import { createTaskSender } from './task-queue.ts';

/** A to-do as the server gave it to this device before the loss. */
export type LostTask = {
  readonly task: Task;
  /**
   * The completions that this device had. The ones that the server lost go
   * first, and in each part the newest ones.
   */
  readonly completions: readonly TaskCompletion[];
  /** The completions that the server has, and that were taken back. */
  readonly reopened: readonly string[];
  /** When this device last knew that the state was the newest one. */
  readonly knownAt: string | null;
};

type ReturnTasksBody = ReturnTasksData['body'];

export type TaskReturnSender = (
  body: ReturnTasksBody,
  signal: AbortSignal,
) => Promise<ServiceOutcome<readonly TaskReturnResult[]>>;

/** The refusal of a creation that holds a to-do of only this device. */
export const lostTaskRefusal = 'task_not_returned';

/** The longest `knownFor` of the contract, in milliseconds. */
const longestTime = 1_000_000_000_000;

/** The wait after a busy answer that names none, and the longest one. */
const busyWaitMs = 5000;
const longestBusyWaitMs = 60_000;

/** How many to-dos may fail alone before the rest waits for the next pass. */
const failureLimit = 2;

const createTaskReturnSender =
  (
    workspaceId: string,
    headers: () => Record<string, string>,
  ): TaskReturnSender =>
  async (body, signal) => {
    const sent = await returnTasks({
      headers: headers(),
      path: { workspaceId },
      body,
      signal,
    });
    return sent.error !== undefined || sent.data === undefined
      ? { ok: false, problem: toProblem(sent.error, sent.response) }
      : { ok: true, value: sent.data.results };
  };

export const taskOperations = (
  workspaceId: string,
  headers: () => Record<string, string>,
) => ({
  sendTask: createTaskSender(workspaceId, headers),
  returnTasks: createTaskReturnSender(workspaceId, headers),
});

export function writableRepeat({ pattern, ...rule }: RepeatRule) {
  return {
    ...rule,
    pattern:
      pattern.frequency === 'weekly'
        ? { ...pattern, weekdays: [...pattern.weekdays] }
        : pattern,
  };
}

function bodyOf(
  { task, completions, reopened, knownAt }: LostTask,
  now: number,
): ReturnTasksBody['tasks'][number] {
  const elapsed = knownAt === null ? longestTime : now - Date.parse(knownAt);
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    due: task.due,
    priority: task.priority,
    assigneeId: task.assigneeId,
    repeat: task.repeat && writableRepeat(task.repeat),
    occurrenceId: task.occurrenceId,
    position: task.position,
    revision: task.revision,
    state: task.state,
    source: task.source,
    reminders: [...task.reminders],
    ...(task.createdAt !== undefined && { createdAt: task.createdAt }),
    completions: completions.map(
      ({ id, occurrenceId, due, completedAt, checkedSteps }) => ({
        id,
        occurrenceId,
        due,
        completedAt,
        ...(checkedSteps && { checkedSteps: [...checkedSteps] }),
      }),
    ),
    reopened: reopened.slice(0, completionLimit),
    knownFor: Math.min(Math.max(elapsed, 0), longestTime),
  };
}

/**
 * Whether the server has no time now. A smaller group would only give it more
 * requests, so the same group waits.
 */
const isBusy = ({ status }: Problem): boolean =>
  status === 503 || status === 429;

/** When to ask a busy server again. Many devices must not come together. */
const afterBusy = (
  { retryAfterMs = busyWaitMs }: Problem,
  ctx: SyncContext,
): number =>
  (ctx.clock ?? Date.now)() +
  Math.min(retryAfterMs, longestBusyWaitMs) * (1 + ctx.random());

type Sent =
  | {
      readonly kind: 'settled';
      /** The to-dos that the server took. One can go in more requests. */
      readonly returned: readonly string[];
      readonly kept: number;
    }
  | { readonly kind: 'failed' | 'rejected' | 'stopped' }
  | { readonly kind: 'ended'; readonly outcome: PushOutcome };

/** What this pass did with the to-dos that the server lost. */
export type TaskReturnRun = {
  readonly outcome: PushOutcome;
  /** The to-dos whose waiting commands must not go yet. */
  readonly held: ReadonlySet<string>;
};

/** Gives back the to-dos that this device holds and the server lost. */
export async function returnLostTasks(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
  send: TaskReturnSender,
  ctx: SyncContext,
  confirmRead: PullChanges,
): Promise<TaskReturnRun> {
  const { history } = ctx;
  const none: TaskReturnRun = { outcome: 'done', held: new Set() };
  if (history === undefined || history.lostTasks === 'none') return none;
  let waiting = await local.tasks.lost(accountId, workspaceId);
  history.lostTasks = waiting.length === 0 ? 'none' : 'waits';
  if (waiting.length === 0) return none;
  const held = new Set(waiting.map(({ task }) => task.id));
  const mayWrite = history.mayWrite === undefined || history.mayWrite();
  if (mayWrite !== true) {
    if (mayWrite === false)
      await local.tasks.showServed(accountId, workspaceId);
    return { outcome: 'done', held };
  }
  if ((ctx.clock ?? Date.now)() < (history.returnsAt ?? 0))
    return { outcome: 'held', held };

  /** The to-dos of a group with completions that did not fit in the request. */
  const unfinished = async (
    group: readonly LostTask[],
  ): Promise<ReadonlySet<string>> => {
    const long = new Set(
      group.flatMap(({ task, completions }) =>
        completions.length > completionLimit ? [task.id] : [],
      ),
    );
    if (long.size === 0) return long;
    const left = await local.tasks.lost(accountId, workspaceId);
    return new Set(
      left.flatMap(({ task }) => (long.has(task.id) ? [task.id] : [])),
    );
  };
  const more = new Set<string>();
  const submit = async (group: readonly LostTask[]): Promise<Sent> => {
    const tasks = group.map((item) => ({
      ...item,
      completions: item.completions.slice(0, completionLimit),
    }));
    const now = (ctx.clock ?? Date.now)();
    const body = {
      deviceId: local.deviceId,
      tasks: tasks.map((item) => bodyOf(item, now)),
    };
    const sent = await sendUntilAnswer<Problem | readonly TaskReturnResult[]>(
      ctx,
      async (signal) => {
        const answer = await send(body, signal);
        return answer.ok || !isBusy(answer.problem)
          ? answer
          : { ok: true, value: answer.problem };
      },
    );
    if (sent.answer === null)
      return isServerFailure(sent.problem)
        ? { kind: 'failed' }
        : { kind: 'ended', outcome: 'deferred' };
    if (sent.answer.ok) {
      const results = sent.answer.value;
      if ('status' in results) {
        history.returnsAt = afterBusy(results, ctx);
        return { kind: 'ended', outcome: 'held' };
      }
      await local.tasks.settleLost(accountId, workspaceId, tasks, results);
      const rest = await unfinished(group);
      for (const { taskId } of results)
        if (rest.has(taskId)) more.add(taskId);
        else held.delete(taskId);
      return {
        kind: 'settled',
        returned: results.flatMap(({ taskId, result }) =>
          result === 'returned' ? [taskId] : [],
        ),
        kept: results.filter(
          ({ result }) => result === 'expired' || result === 'refused',
        ).length,
      };
    }
    const { status, code } = sent.answer.problem;
    if (status === 401) return { kind: 'ended', outcome: 'paused' };
    // A request can reach an older replica during a rolling update.
    if (code === routeNotFoundCode)
      return { kind: 'ended', outcome: 'deferred' };
    if (status === 403 || status === 404) {
      const access = await confirmRead();
      return access === 'done'
        ? { kind: 'stopped' }
        : { kind: 'ended', outcome: access };
    }
    if (status === 423 || code === 'account_locked') {
      ctx.announce({ kind: 'account-locked' });
      return { kind: 'stopped' };
    }
    if (group.length > 1) return { kind: 'rejected' };
    await local.tasks.settleLost(
      accountId,
      workspaceId,
      tasks,
      tasks.map(({ task }) => ({ taskId: task.id, result: 'refused' })),
    );
    for (const { task } of tasks) held.delete(task.id);
    return { kind: 'settled', returned: [], kept: 1 };
  };

  const returned = new Set<string>();
  let kept = 0;
  let failures = 0;
  const finish = (outcome: PushOutcome): TaskReturnRun => {
    if (returned.size + kept > 0)
      ctx.announce({ kind: 'tasks-returned', count: returned.size, kept });
    if (held.size === 0) history.lostTasks = 'none';
    return { outcome, held };
  };
  while (waiting.length > 0) {
    const groups: (readonly LostTask[])[] = [];
    for (let start = 0; start < waiting.length; start += taskReturnLimit)
      groups.push(waiting.slice(start, start + taskReturnLimit));
    for (let group = groups.shift(); group; group = groups.shift()) {
      const sent = await submit(group);
      if (sent.kind === 'ended') return finish(sent.outcome);
      if (sent.kind === 'stopped') return finish('done');
      if (sent.kind === 'settled') {
        for (const taskId of sent.returned) returned.add(taskId);
        kept += sent.kept;
      }
      // One bad to-do must not hold back the others of its group.
      else if (group.length > 1) groups.unshift(...group.map((one) => [one]));
      else if ((failures += 1) >= failureLimit) return finish('held');
    }
    waiting =
      more.size === 0
        ? []
        : (await local.tasks.lost(accountId, workspaceId)).filter(({ task }) =>
            more.has(task.id),
          );
    more.clear();
  }
  return finish(held.size > 0 ? 'held' : 'done');
}

/** Whether a to-do command waits, so a return must come before it. */
export async function hasCommandToSend(
  local: LocalStore,
  accountId: string,
  workspaceId: string,
): Promise<boolean> {
  return (await local.tasks.list(accountId, workspaceId)).some(
    ({ accepted, refusal, failed }) =>
      !accepted && (refusal === null || failed !== undefined),
  );
}
