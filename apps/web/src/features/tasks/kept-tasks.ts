/** The record on this device of the tasks that no store holds. */
import { generateUUID } from '@tidynotebook/core';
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
          .map(({ line, description, id, isEdit, ended }): KeptTask => ({
            line,
            description,
            ...(id !== undefined && { id }),
            ...(isEdit && { isEdit }),
            ...(ended && { ended }),
          }));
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

type KeptTask = Omit<UnsavedTask, keyof TaskPlace | 'again'>;

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object';

function readEnded(value: unknown): Pick<KeptTask, 'ended'> {
  return isObject(value) &&
    typeof value.instant === 'number' &&
    typeof value.day === 'string'
    ? { ended: { instant: value.instant, day: value.day, saved: undefined } }
    : {};
}

/** The tasks of a record of this device, or nothing. */
export const readTasks = (value: unknown): readonly KeptTask[] | null =>
  Array.isArray(value)
    ? value.flatMap((task: unknown) =>
        isObject(task) &&
        typeof task.line === 'string' &&
        typeof task.description === 'string'
          ? [
              {
                line: task.line,
                description: task.description,
                ...(typeof task.id === 'string' && { id: task.id }),
                ...(task.isEdit === true && { isEdit: true }),
                ...readEnded(task.ended),
              },
            ]
          : [],
      )
    : null;

/** Shows the words that a closed page did not save. */
export async function restoreLines(
  place: TaskPlace,
  isSaved: (id: string) => boolean,
): Promise<void> {
  await findClosedTabs();
  if (taskOwner() !== place.accountId) return;
  const record = createTaskWords(
    place.accountId,
    linesSlot,
    readTasks,
    linesId,
  );
  for (const task of record.takeAll([place.workspaceId]).flat())
    if (task.isEdit || task.id === undefined || !isSaved(task.id))
      strandTask({ ...place, ...task });
  if (areTasksKept()) record.clear();
}
