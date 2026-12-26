import { createSearchParams } from 'react-router';

export function taskPath(workspaceId: string, list: string, taskId: string) {
  return '/w/' + workspaceId + '/tasks/' + list + '/' + taskId;
}

/** A task that the address selects, and the workspace that has it. */
export type TaskAddress = {
  readonly workspaceId: string;
  readonly taskId: string;
};

/**
 * The address of a task that a list selects. The list stays in its workspace,
 * so a task of another one has that workspace beside it.
 */
export const selectedTaskPath = (
  workspaceId: string,
  list: string,
  task: TaskAddress,
): string =>
  taskPath(workspaceId, list, task.taskId) +
  (task.workspaceId === workspaceId
    ? ''
    : `?${createSearchParams({ of: task.workspaceId }).toString()}`);

/** The task that the address selects, in its path or as `?task=`. */
export function taskOfAddress(
  pathTask: string | undefined,
  queryTask: string | null,
): string | undefined {
  return pathTask ?? queryTask ?? undefined;
}

/**
 * Where the address goes when the details of a task close: one entry back when
 * the list opened them, else to the list in place of the task.
 */
export function afterTaskClose(
  workspaceId: string,
  list: string,
  openedHere: boolean,
): -1 | string {
  return openedHere ? -1 : '/w/' + workspaceId + '/tasks/' + list;
}
