import { stepLine } from '@tidynotebook/core';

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

/** The description with no steps, for a place that counts them. */
export const descriptionWords = (description: string) =>
  description
    .split('\n')
    .filter((line) => !stepLine.test(line))
    .join('\n')
    .trim();
