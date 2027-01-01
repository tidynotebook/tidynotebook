import { stepLine, type Task, type TaskCompletion } from '@tidynotebook/core';

/**
 * What a row shows of the steps in a description. The rules that change the
 * steps are in `task-steps.ts`, which loads with the side panel.
 */

export function stepCount(description: string) {
  const marks = description
    .split('\n')
    .flatMap((line) => stepLine.exec(line)?.[2] ?? []);
  return {
    total: marks.length,
    done: marks.filter((mark) => mark !== ' ').length,
  };
}

/**
 * The steps as a completion left them. A task that repeats starts its next
 * date with no checks, and the completion keeps the numbers of the old ones.
 */
export function stepCountOf(
  { description, occurrenceId }: Pick<Task, 'description' | 'occurrenceId'>,
  completion?: Pick<TaskCompletion, 'occurrenceId' | 'checkedSteps'>,
) {
  const { total, done } = stepCount(description);
  return {
    total,
    done:
      completion && completion.occurrenceId !== occurrenceId
        ? Math.min(completion.checkedSteps?.length ?? 0, total)
        : done,
  };
}

/** The description with no steps, for a place that counts them. */
export const descriptionWords = (description: string) =>
  description
    .split('\n')
    .filter((line) => !stepLine.test(line))
    .join('\n')
    .trim();
