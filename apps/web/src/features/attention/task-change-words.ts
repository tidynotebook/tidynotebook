import type { TaskEditField } from '@tidynotebook/core';
import type { QueuedTaskCommand, TaskQueueEntry } from '@tidynotebook/sync';
import { deadlineLabel } from '../tasks/date-labels.ts';
import { repeatLabel } from '../tasks/repeat-label.ts';

type Fields = Partial<
  Pick<
    Extract<QueuedTaskCommand, { operation: 'createTask' }>['body'],
    'title' | 'description' | 'due' | 'priority' | 'assigneeId' | 'repeat'
  >
>;

const fieldNames: Record<TaskEditField, string> = {
  title: 'name',
  description: 'description',
  due: 'deadline',
  priority: 'priority',
  assigneeId: 'assignee',
  repeat: 'repeat rule',
  source: 'source link',
  reminders: 'reminders',
};

const fieldName = (field: string): string =>
  Object.entries(fieldNames).find(([key]) => key === field)?.[1] ?? field;

/** What the person typed or chose, one line for each field. */
function fieldLines(
  { title, description, due, priority, assigneeId, repeat }: Fields,
  now: number,
): readonly string[] {
  return [
    ...(title === undefined ? [] : [`Name: ${title}`]),
    ...(description === undefined
      ? []
      : [description ? `Description: ${description}` : 'No description']),
    ...(due === undefined
      ? []
      : [due ? `Deadline: ${deadlineLabel(due, now, 'UTC')}` : 'No deadline']),
    ...(priority === undefined ? [] : [`Priority ${String(priority)}`]),
    ...(assigneeId === undefined
      ? []
      : [assigneeId ? 'New assignee' : 'No assignee']),
    ...(repeat === undefined
      ? []
      : [repeat ? `Repeat: ${repeatLabel(repeat)}` : 'No repeat']),
  ];
}

function changeLines(
  command: QueuedTaskCommand,
  now: number,
): readonly string[] {
  switch (command.operation) {
    case 'createTask': {
      const { title: _title, description, due, ...rest } = command.body;
      return fieldLines(
        {
          ...(description && { description }),
          ...(due && { due }),
          ...(rest.priority !== undefined &&
            rest.priority !== 4 && { priority: rest.priority }),
          ...(rest.repeat && { repeat: rest.repeat }),
        },
        now,
      );
    }
    case 'updateTask': {
      const change = command.body.command;
      if (change.kind === 'edit') {
        const lines = fieldLines(change.fields, now);
        return change.fields.source === undefined
          ? lines
          : [...lines, 'Source link'];
      }
      return [
        change.kind === 'removeReminder'
          ? 'Remove a reminder'
          : 'Set a reminder',
      ];
    }
    case 'completeTask':
      return ['Complete the task'];
    case 'reopenTask':
      return ['Reopen the task'];
    case 'trashTask':
      return ['Move the task to Trash'];
    case 'restoreTask':
      return ['Restore the task from Trash'];
    case 'purgeTask':
      return ['Delete the task permanently'];
    case 'emptyTaskTrash':
      return ['Delete the tasks in Trash permanently'];
  }
}

/** What Needs attention says about one task change, with its typed words. */
export function taskChangeWords(
  {
    command,
    conflicts,
    failed,
  }: Pick<TaskQueueEntry, 'command' | 'conflicts' | 'failed'>,
  /** The name of the task on this device, when the device has the task. */
  name: string | undefined,
  /** The later changes of a task that the server does not have. */
  waiting: readonly QueuedTaskCommand[],
  now: number,
): {
  readonly title: string;
  readonly lines: readonly string[];
  readonly cause: string;
} {
  return {
    title:
      name ??
      (command.operation === 'createTask' ? command.body.title : 'Task change'),
    lines: [command, ...waiting].flatMap((change) => changeLines(change, now)),
    cause: conflicts.length
      ? `Changed on another device: ${conflicts.map(fieldName).join(', ')}.`
      : failed
        ? 'The server could not process this change after several tries.'
        : 'The task could not accept this change.',
  };
}

/** The waiting changes of a task whose creation is in Needs attention. */
export function waitingChanges(
  { command, sequence }: TaskQueueEntry,
  queue: readonly TaskQueueEntry[],
): readonly QueuedTaskCommand[] {
  if (command.operation !== 'createTask') return [];
  const { id } = command.body;
  return queue
    .filter(
      (entry) =>
        entry.sequence > sequence &&
        entry.refusal === null &&
        !entry.accepted &&
        'taskId' in entry.command &&
        entry.command.taskId === id,
    )
    .map((entry) => entry.command);
}
