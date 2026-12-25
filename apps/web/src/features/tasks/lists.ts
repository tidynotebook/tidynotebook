import {
  compareTasks,
  floatingTimeAt,
  taskDueState,
  type Task,
  type TaskCompletion,
  type TaskListSort,
} from '@tidynotebook/core';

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

export const counted = (count: number) =>
  count === 1 ? '1 task' : `${count} tasks`;

export function taskDeadlineList(task: Task, now: number, zone: string) {
  const state = taskDueState(task, now, zone);
  return state === 'overdue' ? 'today' : state;
}

export function taskDestination(
  task: Task,
  list: TaskListId,
  viewedWorkspace: string | null,
  account: string,
  now: number,
  zoneOf: (task: Task) => string,
) {
  if (
    (viewedWorkspace === null || task.workspaceId === viewedWorkspace) &&
    rowsForList(list, [task], [], account, now, zoneOf).length > 0
  )
    return undefined;
  const destination = taskDeadlineList(task, now, zoneOf(task));
  return taskLists.find(({ id }) => id === destination);
}

/** Whether a list of open tasks holds the task. */
function isInList(
  list: Exclude<TaskListId, 'completed'>,
  task: Task,
  account: string,
  now: number,
  zoneOf: (task: Task) => string,
) {
  if (task.trashedAt || task.state !== 'open') return false;
  if (list === 'assigned-to-me') return task.assigneeId === account;
  if (list === 'assigned-to-others')
    return task.assigneeId !== null && task.assigneeId !== account;
  return taskDeadlineList(task, now, zoneOf(task)) === list;
}

/** The number of rows of a list, which needs no order. */
export const countForList = (
  list: Exclude<TaskListId, 'completed'>,
  tasks: readonly Task[],
  account: string,
  now: number,
  zoneOf: (task: Task) => string,
) =>
  tasks.reduce(
    (count, task) => count + Number(isInList(list, task, account, now, zoneOf)),
    0,
  );

export function rowsForList(
  list: TaskListId,
  tasks: readonly Task[],
  completions: readonly TaskCompletion[],
  account: string,
  now: number,
  zoneOf: (task: Task) => string,
  sort: TaskListSort = 'default',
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
    .filter((task) => isInList(list, task, account, now, zoneOf))
    .sort((a, b) => compareTasks(a, b, sort))
    .map((task) => ({ task }));
}

export function groupTaskRows(
  list: TaskListId,
  rows: readonly TaskRow[],
  now: number,
  zone: string,
  zoneOf: (task: Task) => string,
) {
  const groups = Map.groupBy(rows, (row) =>
    list === 'completed' && row.completion
      ? floatingTimeAt(Date.parse(row.completion.completedAt), zone).date
      : list === 'today'
        ? taskDueState(row.task, now, zoneOf(row.task)) === 'overdue'
          ? 'Overdue'
          : 'Today'
        : list === 'upcoming'
          ? (row.task.due?.date ?? '')
          : '',
  );
  if (list === 'upcoming' || list === 'today')
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  return [...groups];
}
