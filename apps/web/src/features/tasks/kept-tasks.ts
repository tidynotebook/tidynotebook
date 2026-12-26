/** The record on this device of the tasks that no store holds. */
import { generateUUID, type Task } from '@tidynotebook/core';
import {
  createTaskWords,
  findClosedTabs,
  recordKey,
  writeWords,
} from '../../lib/task-words.ts';
import {
  areTasksKept,
  keepTasksWith,
  strandTask,
  taskOwner,
  type TaskPlace,
  type UnsavedTask,
} from './unsaved-tasks.ts';

/**
 * The record of this page and its account. Each closed page can leave its own
 * one, and so can an account that signed out with no reload of the page.
 */
export let linesId = generateUUID();
export const linesSlot = 'lines';

let writer = '';
/** The workspaces whose tasks have a record of this page. */
const recorded = new Set<string>();

/** Keeps the tasks on this device from now on. */
export function keepTasksHere(): void {
  keepTasksWith((accountId, tasks) => {
    // The records of the last account are not of this page any more.
    if (accountId !== writer) {
      recorded.clear();
      linesId = generateUUID();
      writer = accountId;
    }
    for (const { workspaceId } of tasks) recorded.add(workspaceId);
    return [...recorded]
      .map((id) => {
        const lines = tasks
          .filter(({ workspaceId }) => workspaceId === id)
          .map(
            ({
              accountId: _account,
              workspaceId: _workspace,
              again: _again,
              ...task
            }): KeptTask => task,
          );
        if (!lines.length) recorded.delete(id);
        return writeWords(
          accountId,
          recordKey(accountId, id, linesSlot, linesId),
          lines.length ? lines : undefined,
        );
      })
      .every(Boolean);
  });
}

export type KeptTask = Omit<UnsavedTask, keyof TaskPlace | 'again'>;

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object';

function readEnded(value: unknown): Pick<KeptTask, 'ended'> {
  return isObject(value) &&
    typeof value.instant === 'number' &&
    typeof value.day === 'string'
    ? { ended: { instant: value.instant, day: value.day, saved: undefined } }
    : {};
}

const isTask = (value: unknown): value is Task =>
  isObject(value) &&
  typeof value.revision === 'number' &&
  [value.id, value.workspaceId, value.title, value.description].every(
    (text) => typeof text === 'string',
  );

const readTask = (task: unknown): KeptTask | null =>
  isObject(task) &&
  typeof task.line === 'string' &&
  typeof task.description === 'string'
    ? {
        line: task.line,
        description: task.description,
        ...(typeof task.id === 'string' && { id: task.id }),
        ...(typeof task.target === 'string' && { target: task.target }),
        ...(task.isEdit === true && { isEdit: true }),
        ...(isTask(task.start) && { start: task.start }),
        ...(isObject(task.fields) && { fields: task.fields }),
        ...readEnded(task.ended),
      }
    : null;

/** The tasks of a record of this device, or nothing if one has another shape. */
export function readTasks(value: unknown): readonly KeptTask[] | null {
  if (!Array.isArray(value)) return null;
  const tasks = value.map(readTask);
  return tasks.every((task) => task !== null) ? tasks : null;
}

/**
 * Shows the words that a closed page did not save. `savedIn` answers which
 * tasks and changes a workspace has on this device.
 */
export async function restoreLines(
  place: TaskPlace,
  savedIn: (workspaceId: string) => Promise<(task: KeptTask) => boolean>,
): Promise<void> {
  await findClosedTabs();
  const record = createTaskWords(
    place.accountId,
    linesSlot,
    readTasks,
    linesId,
  );
  const targetOf = ({ target, start }: KeptTask) =>
    target ?? start?.workspaceId ?? place.workspaceId;
  const take = () => record.takeAll([place.workspaceId]).toReversed().flat();
  const saved = new Map<string, (task: KeptTask) => boolean>();
  for (const target of new Set(
    take().flatMap((task) =>
      task.id === undefined || (task.isEdit && !task.fields)
        ? []
        : [targetOf(task)],
    ),
  ))
    saved.set(target, await savedIn(target));
  if (taskOwner() !== place.accountId) return;
  // Another list can take them during the wait, so this looks again.
  for (const task of take())
    if (!saved.get(targetOf(task))?.(task)) strandTask({ ...place, ...task });
  if (areTasksKept()) record.clear();
}
