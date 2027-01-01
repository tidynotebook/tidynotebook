/** The steps that each change from the list shares: its tasks and the focus. */
import type { Role, Task } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { taskKey } from './completion-feedback.ts';
import { currentTasks } from './current-tasks.ts';
import { counted } from './lists.ts';
import { rowAfterRows } from './row-after.ts';
import { focusOrHeading, pageHeading, rowFocusTarget } from './row-focus.ts';
import { occurrenceOf, type TaskCommands } from './task-commands.ts';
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
  /** States a change that takes some time. Answers how to remove the message. */
  readonly showRunning: (text: string) => () => void;
  readonly fail: (message?: string) => void;
};

/** Runs a change after the ones before it, so that each one sees the last. */
export type InTurn = <T>(work: () => Promise<T>) => Promise<T>;

/**
 * The tasks as this device holds them now. The page can be some frames
 * behind, for example when a person presses two keys at once.
 */
export async function tasksNow(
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
export async function openTasksNow(
  ports: TaskChangePorts,
  tasks: readonly Task[],
) {
  const found = await tasksNow(ports, tasks);
  return tasks.flatMap((task) => {
    const now = found.get(taskKey(task));
    return now?.state === 'open' && !now.trashedAt ? [now] : [];
  });
}

const occurrenceKey = (task: Task) => `${taskKey(task)} ${occurrenceOf(task)}`;

/**
 * The open tasks of these that are still on the same occurrence. A task that
 * repeats is open again after its completion, so a press or a drag that
 * started before it must not change the next occurrence.
 */
export async function openOccurrencesNow(
  ports: TaskChangePorts,
  tasks: readonly Task[],
) {
  const occurrences = new Set(tasks.map(occurrenceKey));
  return (await openTasksNow(ports, tasks)).filter((task) =>
    occurrences.has(occurrenceKey(task)),
  );
}

/** Waits until the page shows the last write. */
export async function shown(ports: TaskChangePorts) {
  await ports.lastRead.current;
  await new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

/**
 * Remembers the row, and keeps the focus in the list after the change: on
 * the next row when the row goes away, else on the row in its new place.
 */
function rowFocusKeeper(
  ports: TaskChangePorts,
  row: HTMLElement,
  task: Task,
  leaves: boolean,
) {
  const next = rowFocusTarget(row, 1, 'task') ?? ports.addButton();
  const heading = pageHeading(row);
  return async () => {
    if (leaves) {
      if (
        row.contains(document.activeElement) ||
        (!row.isConnected && document.activeElement === document.body)
      )
        focusOrHeading(next, heading);
      return;
    }
    await shown(ports);
    if (document.activeElement === document.body)
      focusOrHeading(taskRowElement(task) ?? next, heading);
  };
}

/**
 * Keeps the focus in the list after a change. When the row or the button that
 * had it is gone, a changed task that stays in the list takes it, else the row
 * after them.
 */
export function focusKeeper(
  ports: TaskChangePorts,
  row: HTMLElement | null,
  tasks: readonly Task[],
  leaves: boolean,
) {
  const [task] = tasks;
  if (task && tasks.length === 1 && row?.contains(document.activeElement))
    return rowFocusKeeper(ports, row, task, leaves);
  const next = rowAfterRows(new Set(tasks.map(taskKey))) ?? ports.addButton();
  const heading = document.querySelector<HTMLElement>('main h1');
  return async () => {
    await shown(ports);
    if (document.activeElement !== document.body) return;
    const stays = tasks.map(taskRowElement).find((element) => element !== null);
    focusOrHeading(stays ?? next, heading);
  };
}

/** Names the one task of a change, or counts the tasks of a larger one. */
export const named = (
  tasks: readonly Task[],
  one: string,
  many: (count: string) => string,
) =>
  tasks.length === 1 && tasks[0]
    ? `${one}: "${tasks[0].title}"`
    : many(counted(tasks.length));

/**
 * Makes an undo that runs in turn. `takeBack` answers false after a failure,
 * and the message then states it.
 */
export function createUndo(ports: TaskChangePorts, inTurn: InTurn) {
  return (
    tasks: readonly Task[],
    label: (what: string) => ChangeUndo['label'],
    takeBack: () => Promise<boolean>,
  ): ChangeUndo => ({
    label: label(
      tasks.length === 1 && tasks[0] ? tasks[0].title : counted(tasks.length),
    ),
    task: tasks.length === 1 ? tasks[0] : undefined,
    run: () =>
      inTurn(async () => {
        const undone = await takeBack();
        if (undone) await shown(ports);
        return undone;
      }).catch(() => false),
  });
}
