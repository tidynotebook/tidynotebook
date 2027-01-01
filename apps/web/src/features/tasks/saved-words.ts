/** Whether the words that a closed page left are saved on this device. */
import type { Task } from '@tidynotebook/core';
import { taskEditFields, type EditFields } from './inline-edit.ts';
import { writableRepeat } from './input.ts';
import type { KeptTask } from './kept-tasks.ts';
import type { TaskView } from './lost-task-words.ts';

const has = (task: Task, { repeat, ...fields }: EditFields): boolean =>
  taskEditFields(task, {
    ...task,
    ...fields,
    repeat:
      repeat === undefined
        ? task.repeat && writableRepeat(task.repeat)
        : repeat,
  }) === undefined;

/**
 * A page can end after a save and before it hears of that save. So an edit is
 * looked for in the task and in the changes that wait for the server.
 */
export function isOnDevice(
  { id, isEdit, fields }: KeptTask,
  { tasks, queue }: Pick<TaskView, 'tasks' | 'queue'>,
): boolean {
  if (!isEdit)
    return (
      tasks.some((task) => task.id === id) ||
      queue.some(
        ({ command }) =>
          command.operation === 'createTask' && command.body.id === id,
      )
    );
  if (!fields) return false;
  return (
    tasks.some((task) => task.id === id && has(task, fields)) ||
    queue.some(
      ({ command }) =>
        command.operation === 'updateTask' &&
        command.taskId === id &&
        command.body.command.kind === 'edit' &&
        JSON.stringify(command.body.command.fields) === JSON.stringify(fields),
    )
  );
}
