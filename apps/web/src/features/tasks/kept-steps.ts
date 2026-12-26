import type { Task } from '@tidynotebook/core';
import { createTaskWords } from '../../lib/task-words.ts';
import type { TypedSteps } from './step-list.ts';

const isRow = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object';

const readStep = (row: unknown): TypedSteps['steps'][number] | null =>
  isRow(row) &&
  typeof row.words === 'string' &&
  (row.text === null || typeof row.text === 'string')
    ? {
        text: row.text,
        words: row.words,
        ...(typeof row.nth === 'number' && { nth: row.nth }),
        ...(typeof row.of === 'number' && { of: row.of }),
      }
    : null;

const readNew = (row: unknown): TypedSteps['added'][number] | null =>
  isRow(row) && typeof row.text === 'string'
    ? {
        text: row.text,
        ...(typeof row.known === 'number' && { known: row.known }),
      }
    : null;

/** The typed words of a record of this device, or nothing if one has another shape. */
export function readTypedSteps(value: unknown): TypedSteps | null {
  if (!isRow(value)) return null;
  const { steps, added } = value;
  if (!Array.isArray(steps) || !Array.isArray(added)) return null;
  const typed = { steps: steps.map(readStep), added: added.map(readNew) };
  return typed.steps.every((step) => step !== null) &&
    typed.added.every((step) => step !== null)
    ? { steps: typed.steps, added: typed.added }
    : null;
}

/** Keeps the typed words of the steps of a task on this device. */
export function createStepWords(
  accountId: string,
  { id, workspaceId }: Pick<Task, 'id' | 'workspaceId'>,
) {
  const words = createTaskWords(accountId, `steps:${id}`, readTypedSteps);
  return {
    find: () => words.find([workspaceId])?.value,
    write: (typed: TypedSteps): void => {
      if (typed.steps.length || typed.added.length)
        words.write(workspaceId, typed);
      else words.clear();
    },
  };
}

export type StepWordsKept = ReturnType<typeof createStepWords>;
