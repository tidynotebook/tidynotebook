import type { Task } from '@tidynotebook/core';

/** What a completion does to the selection, for one navigation entry. */
export type TaskCompletionContext = {
  readonly navigation: string;
  intent: {
    task: Task;
    before: Task[];
    completionIds: string[];
  } | null;
};

/** The focusable row of a task in the list. */
export function taskRowElement(task: Task) {
  return document.querySelector<HTMLElement>(
    `[data-task-row="${CSS.escape(task.workspaceId + task.id)}"]`,
  );
}

export function taskAfterCompletion(
  before: readonly Task[],
  visible: readonly Task[],
  task: Task,
): Task | null | undefined {
  const key = (item: Task) => item.workspaceId + item.id;
  const present = new Set(visible.map(key));
  const index = before.findIndex((item) => key(item) === key(task));
  if (index < 0 || present.has(key(task))) return undefined;
  return (
    before.slice(index + 1).find((item) => present.has(key(item))) ??
    before.slice(0, index).findLast((item) => present.has(key(item))) ??
    visible[0] ??
    null
  );
}
