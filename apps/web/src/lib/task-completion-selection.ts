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
