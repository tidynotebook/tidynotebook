/** The changes that take tasks out of the list: completion and Trash. */
import { generateUUID, type Task } from '@tidynotebook/core';
import { taskKey } from './completion-feedback.ts';
import {
  createUndo,
  focusKeeper,
  named,
  openOccurrencesNow,
  tasksNow,
  type InTurn,
  type TaskChangePorts,
} from './task-change-steps.ts';
import { saveEach } from './task-edits.ts';

export function createTaskRemovals(ports: TaskChangePorts, inTurn: InTurn) {
  const { commands, show, fail } = ports;
  const undoOf = createUndo(ports, inTurn);
  return {
    /** States a completed task that is open again. */
    reopened: (task: Task, list: string) =>
      show(
        named([task], `Reopened in ${list}`, String),
        undoOf(
          [task],
          (what) => `Undo the reopening of ${what}`,
          async () => {
            const [now] = await openOccurrencesNow(ports, [task]);
            if (now)
              await commands.complete(now, generateUUID(), generateUUID());
            return true;
          },
        ),
      ),
    /** Completes a set of tasks. One task goes through its check. */
    async complete(
      pressed: readonly Task[],
      closed: (tasks: readonly Task[]) => void,
    ) {
      const tasks = await openOccurrencesNow(ports, pressed);
      if (!tasks.length) return;
      const keepFocus = focusKeeper(ports, null, tasks, true);
      const { saved, failed } = await saveEach(tasks, async (task) => {
        const completionId = generateUUID();
        await commands.complete(task, completionId, generateUUID());
        return { task, completionId };
      });
      if (failed) fail();
      if (!saved.length) return;
      const completed = saved.map(({ task }) => task);
      closed(completed);
      const reopened = new Set<string>();
      show(
        named(completed, 'Completed', (count) => `Completed ${count}`),
        undoOf(
          completed,
          (what) => `Undo the completion of ${what}`,
          async () => {
            // After a failure, a second try sends only the ones that are left.
            const undone = await saveEach(
              saved.filter((one) => !reopened.has(one.completionId)),
              async (one) => {
                await commands.reopen(one.task, one.completionId);
                reopened.add(one.completionId);
              },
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
          (what) => `Undo the move of ${what} to Trash`,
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
