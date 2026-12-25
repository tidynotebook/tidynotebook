/**
 * The steps of a task are the Markdown check boxes in its description, such as
 * `- [ ] Book the hall`. This is the one rule that says which line is a step.
 */

/**
 * The line of a step: what is before the mark, the mark and the words. No part
 * can match the same text in two ways, so a long line stays fast.
 */
export const stepLine =
  /^([ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[)([ xX])\](?:[ \t\r]([^]*))?$/;

export const hasSteps = (description: string) =>
  description.split('\n').some((line) => stepLine.test(line));

function markSteps(
  description: string,
  markOf: (index: number, done: boolean) => boolean,
) {
  let index = 0;
  return description
    .split('\n')
    .map((line) => {
      const mark = stepLine.exec(line)?.[2];
      if (mark === undefined) return line;
      const done = mark !== ' ';
      const next = markOf(index++, done);
      return next === done
        ? line
        : line.replace(/\[[ xX]\]/, next ? '[x]' : '[ ]');
    })
    .join('\n');
}

/** Removes each check and gives the numbers of the steps that had one. */
export function uncheckSteps(description: string) {
  const checked: number[] = [];
  return {
    description: markSteps(description, (index, done) => {
      if (done) checked.push(index);
      return false;
    }),
    checked,
  };
}

/** Puts the checks back on the steps with these numbers. */
export function checkSteps(description: string, checked: readonly number[]) {
  const numbers = new Set(checked);
  return markSteps(description, (index, done) => done || numbers.has(index));
}
