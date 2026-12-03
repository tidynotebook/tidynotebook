import {
  createTask,
  generateUUID,
  type RepeatRule,
  type Role,
  type Task,
} from '@notesapp/core';
import type { CreateTaskInput, TaskRepeat } from '@notesapp/api-client';
import {
  rowsForList,
  taskDeadlineList,
  taskLists,
  type TaskListId,
} from './lists.ts';
import { deadlineLabel } from './date-labels.ts';

export function newTaskDestination(
  body: CreateTaskInput,
  accountId: string,
  workspaceId: string,
  role: Role,
  list: TaskListId,
  viewedWorkspace: string | null,
  displayZone: string,
  zoneOf: (task: Task) => string,
) {
  const result = createTask(body, {
    accountId,
    workspaceId,
    role,
    member: () => true,
    automaticId: null,
    grantId: null,
    clientId: null,
  });
  if (result.kind !== 'created') return null;
  return taskDestination(
    result.task,
    accountId,
    list,
    viewedWorkspace,
    displayZone,
    zoneOf,
    Date.now(),
  );
}

export function taskDestination(
  task: Task,
  accountId: string,
  list: TaskListId,
  viewedWorkspace: string | null,
  displayZone: string,
  zoneOf: (task: Task) => string,
  instant: number,
) {
  const zone = zoneOf(task);
  if (
    (viewedWorkspace === null || task.workspaceId === viewedWorkspace) &&
    rowsForList(list, [task], [], accountId, instant, zoneOf).length
  )
    return null;
  const destination = taskLists.find(
    ({ id }) => id === taskDeadlineList(task, instant, zone),
  );
  return destination
    ? {
        taskId: task.id,
        path: '/w/' + task.workspaceId + '/tasks/' + destination.id,
        label: destination.label,
        deadline: task.due
          ? deadlineLabel(task.due, instant, zone, displayZone)
          : '',
      }
    : null;
}

export function writableRepeat(rule: RepeatRule): TaskRepeat {
  const p = rule.pattern;
  return {
    ...rule,
    pattern: p.frequency === 'weekly' ? { ...p, weekdays: [...p.weekdays] } : p,
  };
}

export function copyTaskInput(
  task: Task,
  mutation: Pick<CreateTaskInput, 'deviceId' | 'mutationId'>,
): CreateTaskInput {
  const occurrenceId = generateUUID();
  return {
    ...mutation,
    id: generateUUID(),
    occurrenceId,
    position: generateUUID(),
    title: task.title,
    description: task.description,
    due: task.due,
    priority: task.priority,
    assigneeId: task.assigneeId,
    repeat: task.repeat ? writableRepeat(task.repeat) : null,
    reminders: task.reminders
      .filter((reminder) => reminder.kind !== 'absolute' || !reminder.spent)
      .map((reminder) =>
        reminder.kind === 'absolute'
          ? { ...reminder, id: generateUUID(), occurrenceId }
          : { ...reminder, id: generateUUID() },
      ),
  };
}
