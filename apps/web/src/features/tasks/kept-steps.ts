import type { Task } from '@tidynotebook/core';
import { createTaskWords } from '../../lib/task-words.ts';
import type { TypedSteps } from './step-list.ts';

const isRow = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object';

/** The typed words of a record of this device, or nothing. */
export function readTypedSteps(value: unknown): TypedSteps | null {
  if (!isRow(value)) return null;
  const { steps, added } = value;
  if (!Array.isArray(steps) || !Array.isArray(added)) return null;
  const rows: readonly unknown[] = steps;
  const news: readonly unknown[] = added;
  return {
    steps: rows.flatMap((row) =>
      isRow(row) &&
      typeof row.words === 'string' &&
      (row.text === null || typeof row.text === 'string')
        ? [{ text: row.text, words: row.words }]
        : [],
    ),
    added: news.flatMap((row) =>
      isRow(row) && typeof row.text === 'string'
        ? [
            {
              text: row.text,
              known: typeof row.known === 'number' ? row.known : 0,
            },
          ]
        : [],
    ),
  };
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
