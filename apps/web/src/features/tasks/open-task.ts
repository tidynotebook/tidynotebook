/** The task that the details panel shows. */
import type { Task } from '@tidynotebook/core';

/** The answer of the server about the task of one navigation. */
export type LinkedTask = {
  readonly navigation: string;
  readonly accountId: string;
  readonly task: Task | null;
  /** The server gave no answer, so a new attempt can succeed. */
  readonly retryable: boolean;
};

/**
 * The newest copy of the requested task that the person can open. A
 * notification can name a task that this device holds in an old state, so it
 * waits for the answer of the server.
 */
export function openableTask(
  cached: Task | undefined,
  linked: LinkedTask | null,
  fromNotification: boolean,
) {
  if (cached && !fromNotification) return cached;
  if (cached && linked?.task && cached.revision > linked.task.revision)
    return cached;
  return linked?.task ?? undefined;
}

/**
 * The task as the panel shows it while a completion runs. The panel keeps the
 * task as it was until the row left the list or returned to it.
 */
export function taskDuringCompletion(
  task: Task | undefined,
  attempt: { readonly task: Task; readonly phase: string } | undefined,
) {
  const checking = attempt?.phase === 'checked' || attempt?.phase === 'leaving';
  if (!task || task.trashedAt) return { selected: undefined, checking };
  return {
    selected:
      attempt && (checking || attempt.phase === 'restoring')
        ? attempt.task
        : task,
    checking,
  };
}
