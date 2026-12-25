/**
 * What a row shows of the steps in a description. The rules that change the
 * steps are in `task-steps.ts`, which loads with the side panel.
 */

/**
 * The line of a step: what is before the mark, the mark and the words. No part
 * can match the same text in two ways, so a long line stays fast.
 */
export const stepLine =
  /^([ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[)([ xX])\](?:[ \t\r]([^]*))?$/;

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
