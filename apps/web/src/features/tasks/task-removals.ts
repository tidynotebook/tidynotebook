/** The changes that take tasks out of the list: completion and Trash. */
import { generateUUID, type Task } from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import {
  createUndo,
  focusKeeper,
  named,
  openTasksNow,
  tasksNow,
  type InTurn,
  type TaskChangePorts,
} from './task-change-steps.ts';
import { saveEach } from './task-edits.ts';

export function createTaskRemovals(ports: TaskChangePorts, inTurn: InTurn) {
  const { commands, show, fail } = ports;
  const undoOf = createUndo(ports, inTurn);
  return {
    /** Completes a set of tasks. One task goes through its check. */
    async complete(pressed: readonly Task[]) {
      const tasks = await openTasksNow(ports, pressed);
      const keepFocus = focusKeeper(ports, null, tasks, true);
      const { saved, failed } = await saveEach(tasks, async (task) => {
        const completionId = generateUUID();
        const { mutationId } = commands.ids();
        await commands.complete(task, completionId, mutationId);
        return { task, completionId, mutationId };
      });
      if (failed) fail();
      if (!saved.length) return;
      const completed = saved.map(({ task }) => task);
      show(
        named(completed, 'Completed', (count) => `Completed ${count}`),
        undoOf(
          completed,
          (what) => `Undo the completion of ${what}`,
          async () => {
            const undone = await saveEach(saved, (one) =>
              commands.reopen(one.task, one.completionId, {
                follows: one.mutationId,
              }),
            );
            return !undone.failed;
          },
        ),
      );
      await keepFocus();
    },
    async trash(
      pressed: readonly Task[],
      row: HTMLElement | null,
      closed: (tasks: readonly Task[]) => void,
    ) {
      const found = await tasksNow(ports, pressed);
      const tasks = pressed
        // An older completed task can be on the page and not on this device.
        .map((task) => found.get(taskKey(task)) ?? task)
        .filter((task) => !task.trashedAt);
      if (!tasks.length) return;
      const keepFocus = focusKeeper(ports, row, tasks, true);
      const { saved, failed } = await saveEach(tasks, async (task) => {
        const mutationId = generateUUID();
        await commands.trash(task, mutationId);
        return { task, mutationId };
      });
      if (failed) fail();
      if (!saved.length) return;
      const moved = saved.map(({ task }) => task);
      closed(moved);
      show(
        named(moved, 'Moved to Trash', (count) => `Moved ${count} to Trash`),
        undoOf(
          moved,
          (what) => `Restore ${what}`,
          async () => {
            const now = await tasksNow(ports, moved);
            const undone = await saveEach(saved, async (one) => {
              const task = now.get(taskKey(one.task));
              if (!task || task.trashedAt)
                await commands.restore(one.task, one.mutationId);
            });
            return !undone.failed;
          },
        ),
      );
      await keepFocus();
    },
  };
}
