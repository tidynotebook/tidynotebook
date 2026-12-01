import { taskDueState, type Task, type TaskCompletion } from '@notesapp/core';

export const taskLists = [
  { id: 'inbox', label: 'Inbox' },
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'completed', label: 'Completed' },
  { id: 'assigned-to-me', label: 'Assigned to me' },
  { id: 'assigned-to-others', label: 'Assigned to others' },
] as const;
export type TaskListId = (typeof taskLists)[number]['id'];
export type TaskRow = { task: Task; completion?: TaskCompletion };

export function taskDeadlineList(task: Task, now: number, zone: string) {
  const state = taskDueState(task, now, zone);
  return state === 'overdue' ? 'today' : state;
}

export function rowsForList(
  list: TaskListId,
  tasks: readonly Task[],
  completions: readonly TaskCompletion[],
  account: string,
  now: number,
  zoneOf: (task: Task) => string,
): TaskRow[] {
  if (list === 'completed') {
    const byId = new Map(
      tasks.filter((task) => !task.trashedAt).map((task) => [task.id, task]),
    );
    return completions
      .flatMap((completion) => {
        const task = byId.get(completion.taskId);
        return task ? [{ task, completion }] : [];
      })
      .sort(
        (a, b) =>
          b.completion.completedAt.localeCompare(a.completion.completedAt) ||
          b.completion.id.localeCompare(a.completion.id),
      );
  }
  return tasks
    .filter((task) => {
      if (task.trashedAt || task.state !== 'open') return false;
      if (list === 'assigned-to-me') return task.assigneeId === account;
      if (list === 'assigned-to-others')
        return task.assigneeId !== null && task.assigneeId !== account;
      return taskDeadlineList(task, now, zoneOf(task)) === list;
    })
    .sort(
      (a, b) =>
        (a.due?.date ?? '9999-12-31').localeCompare(
          b.due?.date ?? '9999-12-31',
        ) ||
        (a.due?.time ?? '24:00').localeCompare(b.due?.time ?? '24:00') ||
        a.priority - b.priority ||
        (a.position < b.position ? -1 : a.position > b.position ? 1 : 0) ||
        a.id.localeCompare(b.id),
    )
    .map((task) => ({ task }));
}
