/** Changes of a task that a person can undo. */
import {
  floatingTimeAt,
  generateUUID,
  taskDueState,
  type RepeatPattern,
  type Task,
} from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import { writableRepeat } from './input.ts';
import type { TaskCommands } from './task-commands.ts';

type EditFields = Partial<Pick<Task, 'due' | 'priority'>>;
type UndoFields = EditFields & Partial<Pick<Task, 'repeat' | 'assigneeId'>>;
export type TaskEdit = {
  /** The task before the change. */
  readonly task: Task;
  readonly fields: EditFields;
};
/** A change in the queue of this device. */
export type SavedEdit = {
  /** The task before the change. */
  readonly task: Task;
  readonly fields: UndoFields;
  readonly mutationId: string;
};
type Commands = Pick<TaskCommands, 'readOnly' | 'update'>;

/** The days of a rule as text, so that two rules can be compared. */
function daysOf(pattern: RepeatPattern) {
  switch (pattern.frequency) {
    case 'daily':
    case 'weekdays':
      return '';
    case 'weekly':
      return pattern.weekdays.toSorted((a, b) => a - b).join();
    case 'monthly':
      return 'day' in pattern.on
        ? `day ${pattern.on.day}`
        : `${pattern.on.ordinal} weekday ${pattern.on.weekday}`;
    case 'yearly':
      return `${pattern.month}-${pattern.day}`;
  }
}

const isSameRepeat = (one: Task['repeat'], other: Task['repeat']) =>
  one?.anchor === other?.anchor &&
  one?.interval === other?.interval &&
  one?.until === other?.until &&
  one?.pattern.frequency === other?.pattern.frequency &&
  (one && daysOf(one.pattern)) === (other && daysOf(other.pattern));

/** Whether the task still has the values that the change gave it. */
function holds(task: Task, { due, priority, repeat, assigneeId }: UndoFields) {
  return (
    (due === undefined ||
      (task.due?.date === due?.date && task.due?.time === due?.time)) &&
    (priority === undefined || task.priority === priority) &&
    (repeat === undefined || isSameRepeat(task.repeat, repeat)) &&
    (assigneeId === undefined || task.assigneeId === assigneeId)
  );
}

/** Saves each item on its own. Answers the ones that this device holds. */
export async function saveEach<T, R>(
  items: readonly T[],
  save: (item: T) => Promise<R>,
) {
  const results = await Promise.allSettled(items.map(save));
  return {
    saved: results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    ),
    failed: results.some(({ status }) => status === 'rejected'),
  };
}

export const saveEdits = (commands: Commands, edits: readonly TaskEdit[]) =>
  saveEach(edits, async ({ task, fields }): Promise<SavedEdit> => {
    const mutationId = generateUUID();
    await commands.update(
      task,
      {
        kind: 'edit',
        fields,
        ...(fields.due !== undefined && { nextOccurrenceId: generateUUID() }),
      },
      { mutationId },
    );
    return { task, fields, mutationId };
  });

/** Moves each deadline to today in the time zone of its own task. */
export function editsToToday(
  commands: Commands,
  tasks: readonly Task[],
  instant: number,
  zoneOf: (task: Task) => string,
): readonly TaskEdit[] {
  return tasks.flatMap((task) => {
    const { date } = floatingTimeAt(instant, zoneOf(task));
    return commands.readOnly(task) || !task.due || task.due.date === date
      ? []
      : [{ task, fields: { due: { ...task.due, date } } }];
  });
}

/** A task with an earlier time stays overdue, so it is not due today. */
export function dueToday(
  edits: readonly TaskEdit[],
  instant: number,
  zoneOf: (task: Task) => string,
): number {
  return edits.filter(
    ({ task, fields }) =>
      taskDueState({ ...task, ...fields }, instant, zoneOf(task)) === 'today',
  ).length;
}

/**
 * Puts the earlier values back. A task that changed again in the meantime
 * keeps its newer values. The first occurrence id also comes back, because
 * the reminders of a repeating task belong to it.
 *
 * Each undo follows its change in the queue, so it goes to the server only
 * after the server applied that change, and with the revision of that answer.
 */
export async function undoEdits(
  commands: Commands,
  edits: readonly SavedEdit[],
  current: ReadonlyMap<string, Task>,
  /** The undos that an earlier try saved. This one adds its own. */
  undone = new Set<string>(),
) {
  const { saved, failed } = await saveEach(
    edits,
    async ({ task, fields, mutationId }) => {
      if (undone.has(mutationId)) return true;
      const now = current.get(taskKey(task));
      if (
        !now ||
        now.trashedAt ||
        now.state !== task.state ||
        !holds(now, fields)
      )
        return false;
      await commands.update(
        task,
        {
          kind: 'edit',
          fields: {
            ...(fields.due !== undefined && { due: task.due }),
            ...(fields.priority !== undefined && { priority: task.priority }),
            ...(fields.repeat !== undefined && {
              repeat: task.repeat && writableRepeat(task.repeat),
            }),
            ...(fields.assigneeId !== undefined && {
              assigneeId: task.assigneeId,
            }),
          },
          ...(fields.due !== undefined && {
            nextOccurrenceId: task.occurrenceId,
          }),
        },
        { follows: mutationId },
      );
      undone.add(mutationId);
      return true;
    },
  );
  return { undone: saved.filter(Boolean).length, failed };
}
