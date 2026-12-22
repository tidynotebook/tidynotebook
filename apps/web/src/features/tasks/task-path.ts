export function taskPath(workspaceId: string, list: string, taskId: string) {
  return '/w/' + workspaceId + '/tasks/' + list + '/' + taskId;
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
