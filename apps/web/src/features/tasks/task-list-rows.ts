/** The rows of a task list and the groups that the page draws. */
import type { Task, TaskCompletion, TaskListSort } from '@tidynotebook/core';
import {
  taskKey,
  tasksDuringCompletion,
  type CompletionFeedback,
} from './completion-feedback.ts';
import {
  groupTaskRows,
  rowsForList,
  type TaskListId,
  type TaskRow,
} from './lists.ts';

type Attempts = CompletionFeedback['attempts'];
export type TaskGroups = readonly (readonly [string, readonly TaskRow[]])[];

/** From this number of rows, the browser skips the rows out of view. */
const longListRows = 150;

/** Whether the groups together hold a long list. */
export const isLongList = (groups: TaskGroups) =>
  groups.reduce((sum, [, rows]) => sum + rows.length, 0) >= longListRows;

/** The identity of a row, which one task can have for each completion. */
export const taskRowKey = ({ task, completion }: TaskRow) =>
  completion?.id ?? taskKey(task);

/**
 * The tasks and completions of this device, with the older ones that the
 * server gave. The device wins, because it holds the changes that wait. An
 * occurrence that is open on the device was reopened, so its older completion
 * is not known any more.
 */
export function knownTaskRecords(
  tasks: readonly Task[],
  completions: readonly TaskCompletion[],
  older: readonly { task: Task; completion: TaskCompletion }[],
) {
  const knownTasks = new Map(tasks.map((task) => [taskKey(task), task]));
  const knownCompletions = new Map(completions.map((item) => [item.id, item]));
  for (const { task, completion } of older) {
    const key = taskKey(task);
    const current = knownTasks.get(key) ?? task;
    knownTasks.set(key, current);
    const reopened =
      current.state === 'open' &&
      current.occurrenceId === completion.occurrenceId;
    if (!knownCompletions.has(completion.id) && !reopened)
      knownCompletions.set(completion.id, completion);
  }
  return { tasks: knownTasks, completions: knownCompletions };
}

type ListOrder = {
  list: TaskListId;
  known: ReturnType<typeof knownTaskRecords>;
  account: string;
  now: number;
  zone: string;
  zoneOf: (task: Task) => string;
  sort: TaskListSort;
};

function rowsAndGroups(
  { list, known, account, now, zone, zoneOf, sort }: ListOrder,
  tasks: readonly Task[],
): { rows: readonly TaskRow[]; groups: TaskGroups } {
  const completions = [...known.completions.values()];
  const rows = rowsForList(
    list,
    tasks,
    completions,
    account,
    now,
    zoneOf,
    sort,
  );
  return { rows, groups: groupTaskRows(list, rows, now, zone, zoneOf) };
}

/** The rows of the list with no completion that runs. */
export const openTaskRows = (order: ListOrder) =>
  rowsAndGroups(order, [...order.known.tasks.values()]);

/**
 * The rows of the list. `groups` also holds each row that leaves or returns
 * with a completion. `openGroups` then holds only the rows that an action on a
 * whole group can change, and it is `null` while no completion runs.
 */
export function taskListRows(
  order: ListOrder,
  open: ReturnType<typeof openTaskRows>,
  attempts: Attempts,
  spaces?: ReadonlyMap<string, unknown>,
) {
  if (order.list === 'completed' || !attempts.size)
    return { ...open, openGroups: null };
  // The list of another workspace loses the task at the answer of the server,
  // which can come before the row left, and has it again only after Undo. The
  // row of a workspace that the person lost goes at once.
  const leaving = [...(spaces ? attempts : [])].flatMap(
    ([key, { phase, task }]) =>
      !order.known.tasks.has(key) &&
      phase !== 'hidden' &&
      spaces?.has(task.workspaceId)
        ? [task]
        : [],
  );
  return {
    ...rowsAndGroups(order, [
      ...tasksDuringCompletion(order.known.tasks, attempts),
      ...leaving,
    ]),
    openGroups: new Map(open.groups),
  };
}

/** The last completion of each task, which is the only one that can reopen. */
export function latestCompletions(rows: readonly TaskRow[]) {
  const latest = new Map<string, string>();
  for (const { task, completion } of rows)
    if (completion && !latest.has(task.id)) latest.set(task.id, completion.id);
  return latest;
}

/**
 * The one tab stop of the list: the row that last had the focus, else the
 * selected row, else the first. Arrow keys move between the rows.
 */
export function tabStopRow(
  groups: TaskGroups,
  focused: string | null,
  selected: string | null,
) {
  const keys = groups.flatMap(([, rows]) => rows.map(taskRowKey));
  return (
    [focused, selected].find((key) => key !== null && keys.includes(key)) ??
    keys[0]
  );
}

/** The motion of a row. A row that returns with no animation has none. */
export function rowMotion(attempts: Attempts, task: Task) {
  const attempt = attempts.get(taskKey(task));
  return attempt?.phase === 'restoring' && !attempt.animateReturn
    ? undefined
    : attempt?.phase;
}

/** A heading moves only when all of its rows move the same way. */
export function headingMotion(
  phases: readonly ReturnType<typeof rowMotion>[],
): 'leaving' | 'restoring' | undefined {
  if (phases.every((phase) => phase === 'leaving')) return 'leaving';
  if (phases.every((phase) => phase === 'restoring')) return 'restoring';
  return undefined;
}
