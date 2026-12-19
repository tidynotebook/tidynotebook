export function taskPath(workspaceId: string, list: string, taskId: string) {
  return '/w/' + workspaceId + '/tasks/' + list + '/' + taskId;
}
