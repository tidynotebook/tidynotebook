import type { Role, Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { tasksWithPending, type ShownTask } from './pending.ts';

/** The tasks of a workspace with every change that this device holds. */
export async function currentTasks({
  store,
  accountId,
  workspaceId,
  role,
  zoneOf,
}: {
  readonly store: Pick<LocalStore, 'tasks'>;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly role: Role;
  readonly zoneOf: (task: Task) => string;
}): Promise<readonly ShownTask[]> {
  const view = await store.tasks.readView(accountId, workspaceId);
  const { tasks } = await tasksWithPending(
    view.tasks,
    view.completions,
    view.queue,
    accountId,
    workspaceId,
    role,
    zoneOf,
    Date.now(),
  );
  return tasks;
}
