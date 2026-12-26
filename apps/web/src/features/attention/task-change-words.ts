import type { TaskEditField } from '@tidynotebook/core';
import {
  lostTaskRefusal,
  type QueuedTaskCommand,
  type TaskDirectoryMember,
  type TaskQueueEntry,
} from '@tidynotebook/sync';
import { taskDescriptionLimit, taskNameLimit } from '../../lib/task-limits.ts';
import { dayLabel } from '../tasks/date-labels.ts';
import { repeatLabel } from '../tasks/repeat-label.ts';
import { lineEdits } from './merge-lines.ts';

type Members = readonly TaskDirectoryMember[];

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

/** The changed lines of a description, or all of it when its start is unknown. */
function descriptionLines(description: string, before: string | undefined) {
  if (!description) return ['No description'];
  if (!before) return [`Description: ${description}`];
  return lineEdits(before, description).map(({ removed, added }) =>
    added.length
      ? `Description: ${added.join('\n')}`
      : `Removed from the description: ${removed.join('\n')}`,
  );
}

/** What the person typed or chose, one line for each field. */
function fieldLines(
  { title, description, due, priority, assigneeId, repeat }: Fields,
  members: Members,
  before?: string,
): readonly string[] {
  const assignee = members.find(({ accountId }) => accountId === assigneeId);
  return [
    ...(title === undefined ? [] : [`Name: ${title}`]),
    ...(description === undefined ? [] : descriptionLines(description, before)),
    ...(due === undefined
      ? []
      : [
          due
            ? `Deadline: ${[dayLabel(due.date), due.time].filter(Boolean).join(', ')}`
            : 'No deadline',
        ]),
    ...(priority === undefined ? [] : [`Priority: P${String(priority)}`]),
    ...(assigneeId === undefined
      ? []
      : [
          assignee
            ? `Assignee: ${assignee.name}`
            : assigneeId
              ? 'New assignee'
              : 'No assignee',
        ]),
    ...(repeat === undefined
      ? []
      : [repeat ? `Repeat: ${repeatLabel(repeat)}` : 'No repeat']),
  ];
}

function changeLines(
  command: QueuedTaskCommand,
  members: Members,
): readonly string[] {
  switch (command.operation) {
    case 'createTask': {
      const { title: _title, description, due, ...rest } = command.body;
      const fields = {
        ...(description && { description }),
        ...(due && { due }),
        ...(rest.priority !== undefined &&
          rest.priority !== 4 && { priority: rest.priority }),
        ...(rest.repeat && { repeat: rest.repeat }),
      };
      return fieldLines(fields, members);
    }
    case 'updateTask': {
      const change = command.body.command;
      if (change.kind === 'edit') {
        const lines = fieldLines(change.fields, members, command.before);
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

/** Typed words of a task as the text of a note. */
export const taskWordsText = (
  name: string,
  words: Pick<Fields, 'title' | 'description'>,
): string => [`Task: ${name}`, ...fieldLines(words, [])].join('\n\n');

/** One task change as the text of a note, with each word that it holds. */
export function taskChangeText(
  command: QueuedTaskCommand,
  name: string,
): string {
  const whole =
    command.operation === 'updateTask' && command.body.command.kind === 'edit'
      ? fieldLines(command.body.command.fields, [])
      : changeLines(command, []);
  return [`Task: ${name}`, ...whole].join('\n\n');
}

/** The fields that a change gives to its task. */
const fieldsOf = (command: QueuedTaskCommand): Fields | null =>
  command.operation === 'createTask'
    ? command.body
    : command.operation === 'updateTask' && command.body.command.kind === 'edit'
      ? command.body.command.fields
      : null;

/** The name and the description that the person typed. */
const typedWords = (command: QueuedTaskCommand): readonly string[] => {
  const { title, description } = fieldsOf(command) ?? {};
  return [title, description].flatMap((words) => words || []);
};

/** Whether a change gives the task to a person who is not a known member. */
function assignsStranger(command: QueuedTaskCommand, members: Members) {
  const fields = fieldsOf(command);
  return (
    !!fields?.assigneeId &&
    members.length > 0 &&
    !members.some(({ accountId }) => accountId === fields.assigneeId)
  );
}

/** Names the words that are over a limit, or nothing. */
function tooLongCause(command: QueuedTaskCommand): string | undefined {
  const { title = '', description = '' } = fieldsOf(command) ?? {};
  const [field, limit] =
    title.length > taskNameLimit
      ? (['name', taskNameLimit] as const)
      : (['description', taskDescriptionLimit] as const);
  return field === 'name' || description.length > limit
    ? `The ${field} has more than ${limit.toLocaleString('en')} characters. Copy the text, and add it again with a shorter ${field}.`
    : undefined;
}

/** Why the server did not take a change. */
function refusalCause(
  { command, refusal }: Pick<TaskQueueEntry, 'command' | 'refusal'>,
  members: Members,
): string {
  const tooLong = tooLongCause(command);
  switch (refusal) {
    case lostTaskRefusal:
      return 'The server lost this task and could not take it back. It is only on this device. Apply again makes a new task.';
    case 'trashed':
      return 'The task is in Trash. Restore it before you apply this change again.';
    case 'permission':
      return 'Your role in this workspace cannot make this change.';
    case 'reminder_not_found':
      return 'The task does not have this reminder now.';
    case 'later_completion':
      return 'The task was completed again after this.';
    case 'invalid':
      if (!tooLong && assignsStranger(command, members))
        return 'The new assignee is not a member of this workspace.';
  }
  return tooLong ?? 'The task could not accept this change.';
}

/** What Needs attention says about one task change, with its typed words. */
export function taskChangeWords(
  {
    command,
    refusal,
    conflicts,
    failed,
  }: Pick<TaskQueueEntry, 'command' | 'refusal' | 'conflicts' | 'failed'>,
  /** The name of the task on this device, when the device has the task. */
  name: string | undefined,
  /** The later changes of a task that the server does not have. */
  waiting: readonly QueuedTaskCommand[],
  /** The members of the workspace that this device knows. */
  members: Members,
): {
  readonly title: string;
  readonly lines: readonly string[];
  readonly cause: string;
  /** The words that the person typed, or nothing. */
  readonly typed: string;
} {
  return {
    title:
      name ??
      (command.operation === 'createTask' ? command.body.title : 'Task change'),
    lines: [command, ...waiting].flatMap((change) =>
      changeLines(change, members),
    ),
    cause: conflicts.length
      ? // The server does not say who made the other change.
        `Changed ${members.length > 1 ? 'by another person, ' : ''}in another tab or on another device: ${conflicts.map(fieldName).join(', ')}.`
      : failed
        ? 'The server could not process this change after several tries.'
        : refusalCause({ command, refusal }, members),
    typed: [command, ...waiting].flatMap(typedWords).join('\n\n'),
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
