/** Changes of the deadline or the priority that a person can undo. */
import {
  floatingTimeAt,
  generateUUID,
  taskDueState,
  type Task,
} from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import type { TaskCommands } from './task-commands.ts';

type EditFields = Partial<Pick<Task, 'due' | 'priority'>>;
export type TaskEdit = {
  /** The task before the change. */
  readonly task: Task;
  readonly fields: EditFields;
};
/** A change in the queue of this device. */
export type SavedEdit = TaskEdit & { readonly mutationId: string };
type Commands = Pick<TaskCommands, 'readOnly' | 'update'>;

/** Whether the task still has the values that the change gave it. */
function holds(task: Task, { due, priority }: EditFields) {
  return (
    (due === undefined ||
      (task.due?.date === due?.date && task.due?.time === due?.time)) &&
    (priority === undefined || task.priority === priority)
  );
}

/** Saves each change on its own. Answers the ones that this device holds. */
export async function saveEdits(
  commands: Commands,
  edits: readonly TaskEdit[],
) {
  const results = await Promise.allSettled(
    edits.map(async ({ task, fields }): Promise<SavedEdit> => {
      const mutationId = generateUUID();
      await commands.update(
        task,
        {
          kind: 'edit',
          fields,
          ...(fields.due !== undefined && { nextOccurrenceId: generateUUID() }),
        },
        task.revision,
        { mutationId },
      );
      return { task, fields, mutationId };
    }),
  );
  return {
    saved: results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    ),
    failed: results.some(({ status }) => status === 'rejected'),
  };
}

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
) {
  const results = await Promise.allSettled(
    edits.map(async ({ task, fields, mutationId }) => {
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
          },
          ...(fields.due !== undefined && {
            nextOccurrenceId: task.occurrenceId,
          }),
        },
        task.revision,
        { follows: mutationId },
      );
      return true;
    }),
  );
  return {
    undone: results.filter((r) => r.status === 'fulfilled' && r.value).length,
    failed: results.some(({ status }) => status === 'rejected'),
  };
}
