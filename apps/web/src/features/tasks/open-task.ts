/** The task that the details panel shows. */
import type { Task } from '@tidynotebook/core';
import type { OtherTask } from './all-workspaces.ts';

/** The answer of the server about the task of one navigation. */
export type LinkedTask = {
  readonly navigation: string;
  readonly accountId: string;
  readonly task: Task | null;
  /** The server gave no answer, so a new attempt can succeed. */
  readonly retryable: boolean;
  /** The server has no such task for this person. */
  readonly isGone?: boolean;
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
 * The copy of this device of a task of another workspace: the newer one of its
 * list and of its store. The page does not sync that workspace, so a copy that
 * the list lacks can be old, and the server must say more about it.
 */
export function copyOfOther(
  listed: Task | undefined,
  other: OtherTask | undefined,
  linked: LinkedTask | null,
) {
  const stored = other?.task;
  const isGone = linked?.isGone && !other?.isNew;
  return {
    cached: isGone
      ? undefined
      : listed && (!stored || listed.revision > stored.revision)
        ? listed
        : stored,
    reading: !listed && !other,
    isOld: !listed && !other?.isNew && !linked?.task,
  };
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
