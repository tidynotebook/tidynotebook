import type { Task } from '@tidynotebook/core';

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
