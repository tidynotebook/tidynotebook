/**
 * The changes that a person makes from a row or a heading of the list, with
 * their message, their undo and the place of the focus after them. The page
 * loads this module with the first change.
 */
import type { Task } from '@tidynotebook/core';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { taskKey } from './completion-feedback.ts';
import { deadlineLabel } from './date-labels.ts';
import { focusOrHeading, pageHeading, rowFocusTarget } from './row-focus.ts';
import { dueOn } from './schedule.ts';
import type { TaskCommands } from './task-commands.ts';
import {
  dueToday,
  editsToToday,
  saveEdits,
  undoEdits,
  type TaskEdit,
} from './task-edits.ts';
import type { ChangeUndo } from './use-change-notice.ts';

export type TaskChangePorts = {
  readonly commands: TaskCommands;
  /** The tasks of the list with the last write. */
  readonly newest: { readonly current: ReadonlyMap<string, Task> };
  /** Settles when the list has the newest write of this device. */
  readonly lastRead: { readonly current: Promise<void> | undefined };
  readonly zoneOf: (task: Task) => string;
  /** Whether the list drops the task after a change. */
  readonly leaves: (task: Task) => boolean;
  readonly addButton: () => HTMLElement | null;
  readonly show: (text: string, undo?: ChangeUndo) => void;
  readonly fail: (message?: string) => void;
};

const undoFailure = 'The change could not be undone. Try again.';

export function createTaskChanges(ports: TaskChangePorts) {
  const { commands, newest, zoneOf, show, fail } = ports;

  /** Waits until the page shows the last write. */
  async function shown() {
    await ports.lastRead.current;
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }

  /**
   * Remembers the row, and keeps the focus in the list after the change: on
   * the next row when the row goes away, else on the row in its new place.
   */
  function focusKeeper(row: HTMLElement | null, task: Task, leaves: boolean) {
    const next = row && (rowFocusTarget(row, 1, 'task') ?? ports.addButton());
    const heading = row && pageHeading(row);
    return async () => {
      if (!row) return;
      if (leaves) {
        if (
          row.contains(document.activeElement) ||
          (!row.isConnected && document.activeElement === document.body)
        )
          focusOrHeading(next, heading);
        return;
      }
      await shown();
      if (document.activeElement === document.body)
        focusOrHeading(taskRowElement(task) ?? next, heading);
    };
  }

  const undoOf = (
    saved: readonly TaskEdit[],
    label: string,
    task?: Task,
  ): ChangeUndo => ({
    label,
    task,
    async run() {
      const { undone, failed } = await undoEdits(
        commands,
        saved,
        newest.current,
      );
      if (failed) {
        fail(undoFailure);
        return false;
      }
      if (undone < saved.length)
        show(
          saved.length === 1
            ? 'The task changed again, so it keeps its new values.'
            : `Undid ${undone} of ${saved.length} changes. The other tasks changed again.`,
        );
      await shown();
      return true;
    },
  });

  async function edit(task: Task, fields: TaskEdit['fields'], text: string) {
    const keepFocus = focusKeeper(
      taskRowElement(task),
      task,
      ports.leaves({ ...task, ...fields }),
    );
    const { saved } = await saveEdits(commands, [{ task, fields }]);
    if (!saved.length) return fail();
    show(
      `${text}: "${task.title}"`,
      undoOf(saved, `Undo the change of ${task.title}`, task),
    );
    await keepFocus();
  }

  return {
    async reschedule(task: Task, date: string | null) {
      const due = dueOn(task, date);
      if (due?.date === task.due?.date) return;
      const day =
        due && deadlineLabel({ date: due.date }, Date.now(), zoneOf(task));
      await edit(task, { due }, day ? `Moved to ${day}` : 'Removed the date');
    },
    async prioritize(task: Task, priority: Task['priority']) {
      if (priority !== task.priority)
        await edit(task, { priority }, `Set to priority ${priority}`);
    },
    async moveToToday(tasks: readonly Task[]) {
      const instant = Date.now();
      const { saved, failed } = await saveEdits(
        commands,
        editsToToday(commands, tasks, instant, zoneOf),
      );
      if (failed) fail();
      if (!saved.length) {
        if (!failed) show('These tasks are due today. Their time passed.');
        return;
      }
      const count = saved.length;
      const late = count - dueToday(saved, instant, zoneOf);
      show(
        `Moved ${count === 1 ? '1 task' : `${count} tasks`} to Today.` +
          (late
            ? ` ${late === 1 ? '1 is' : `${late} are`} still overdue, because the time passed.`
            : ''),
        undoOf(saved, 'Undo the move to Today'),
      );
      await shown();
      if (document.activeElement === document.body)
        focusOrHeading(null, document.querySelector('main h1'));
    },
    async trash(task: Task, row: HTMLElement | null, closed: () => void) {
      const keepFocus = focusKeeper(row, task, true);
      try {
        await commands.trash(task);
      } catch {
        return fail();
      }
      closed();
      show(`Moved to Trash: "${task.title}"`, {
        label: `Restore ${task.title}`,
        task,
        async run() {
          const revision = newest.current.get(taskKey(task))?.revision ?? 0;
          try {
            await commands.restore(task, Math.max(revision, task.revision + 1));
          } catch {
            fail(undoFailure);
            return false;
          }
          await shown();
          return true;
        },
      });
      await keepFocus();
    },
  };
}
