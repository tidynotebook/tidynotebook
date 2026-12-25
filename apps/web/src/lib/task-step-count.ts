/**
 * What a row shows of the steps in a description. The rules that change the
 * steps are in `task-steps.ts`, which loads with the side panel.
 */
const stepLines = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[[ x]\](?:[ \t].*)?$/gim;

export function stepCount(description: string) {
  const steps = description.match(stepLines) ?? [];
  return {
    total: steps.length,
    done: steps.filter((step) => /^[^[]*\[x/i.test(step)).length,
  };
}

/** The description with no steps, for a place that counts them. */
export const descriptionWords = (description: string) =>
  description.replace(stepLines, '').trim();
