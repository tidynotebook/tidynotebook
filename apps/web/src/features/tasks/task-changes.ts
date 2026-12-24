/**
 * The changes that a person makes from a row or a heading of the list, with
 * their message, their undo and the place of the focus after them. The page
 * loads this module with the first change.
 */
import { generateUUID, type Role, type Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { taskKey } from './completion-feedback.ts';
import { currentTasks } from './current-tasks.ts';
import { deadlineLabel } from './date-labels.ts';
import { focusOrHeading, pageHeading, rowFocusTarget } from './row-focus.ts';
import { dueOn } from './schedule.ts';
import type { TaskCommands } from './task-commands.ts';
import {
  dueToday,
  editsToToday,
  saveEdits,
  undoEdits,
  type SavedEdit,
  type TaskEdit,
} from './task-edits.ts';
import type { ChangeUndo } from './use-change-notice.ts';

export type TaskChangePorts = {
  readonly commands: TaskCommands;
  readonly store: Pick<LocalStore, 'tasks'> | null;
  readonly accountId: string;
  readonly roles: ReadonlyMap<string, Role>;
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

/** Runs a change after the ones before it, so that each one sees the last. */
export type InTurn = <T>(work: () => Promise<T>) => Promise<T>;

/**
 * The tasks as this device holds them now. The page can be some frames
 * behind, for example when a person presses two keys at once.
 */
async function tasksNow(
  { store, accountId, roles, zoneOf }: TaskChangePorts,
  tasks: readonly Task[],
) {
  const found = new Map<string, Task>();
  if (!store) return found;
  for (const workspaceId of new Set(tasks.map((task) => task.workspaceId))) {
    const role = roles.get(workspaceId);
    if (!role) continue;
    for (const task of await currentTasks({
      store,
      accountId,
      workspaceId,
      role,
      zoneOf,
    }))
      found.set(taskKey(task), task);
  }
  return found;
}

/** The open tasks of these, with their last values. */
async function openTasksNow(ports: TaskChangePorts, tasks: readonly Task[]) {
  const found = await tasksNow(ports, tasks);
  return tasks.flatMap((task) => {
    const now = found.get(taskKey(task));
    return now?.state === 'open' && !now.trashedAt ? [now] : [];
  });
}

export function createTaskChanges(ports: TaskChangePorts, inTurn: InTurn) {
  const { commands, zoneOf, show, fail } = ports;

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
    saved: readonly SavedEdit[],
    label: ChangeUndo['label'],
    task?: Task,
  ): ChangeUndo => ({
    label,
    task,
    run: () =>
      inTurn(async () => {
        const { undone, failed } = await undoEdits(
          commands,
          saved,
          await tasksNow(
            ports,
            saved.map((edit) => edit.task),
          ),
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
      }).catch(() => {
        fail(undoFailure);
        return false;
      }),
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
    async reschedule(pressed: Task, date: string | null) {
      const [task] = await openTasksNow(ports, [pressed]);
      if (!task) return;
      const due = dueOn(task, date);
      if (due?.date === task.due?.date) return;
      const day =
        due && deadlineLabel({ date: due.date }, Date.now(), zoneOf(task));
      await edit(task, { due }, day ? `Moved to ${day}` : 'Removed the date');
    },
    async prioritize(pressed: Task, priority: Task['priority']) {
      const [task] = await openTasksNow(ports, [pressed]);
      if (task && priority !== task.priority)
        await edit(task, { priority }, `Set to priority ${priority}`);
    },
    async moveToToday(tasks: readonly Task[]) {
      const instant = Date.now();
      const { saved, failed } = await saveEdits(
        commands,
        editsToToday(
          commands,
          await openTasksNow(ports, tasks),
          instant,
          zoneOf,
        ),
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
    async trash(pressed: Task, row: HTMLElement | null, closed: () => void) {
      const found = await tasksNow(ports, [pressed]);
      // An older completed task can be on the page and not on this device.
      const task = found.get(taskKey(pressed)) ?? pressed;
      if (task.trashedAt) return;
      const keepFocus = focusKeeper(row, task, true);
      const mutationId = generateUUID();
      try {
        await commands.trash(task, mutationId);
      } catch {
        return fail();
      }
      closed();
      show(`Moved to Trash: "${task.title}"`, {
        label: `Undo the move of ${task.title} to Trash`,
        task,
        run: () =>
          inTurn(async () => {
            const now = (await tasksNow(ports, [task])).get(taskKey(task));
            if (!now || now.trashedAt) await commands.restore(task, mutationId);
            await shown();
            return true;
          }).catch(() => {
            fail(undoFailure);
            return false;
          }),
      });
      await keepFocus();
    },
  };
}
