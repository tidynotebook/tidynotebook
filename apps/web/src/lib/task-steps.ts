/**
 * The steps of a task: the Markdown check boxes in its description, such as
 * `- [ ] Book the hall`. The description stays the one place that holds them,
 * so each device, export and integration keeps them as text.
 */
import { stepLine } from './task-step-count.ts';

export type TaskStep = {
  /** The line of the description that holds the step. */
  readonly line: number;
  readonly text: string;
  readonly done: boolean;
  /** Which of the steps with the same words this is. */
  readonly copy: number;
  /** How many steps have these words. */
  readonly copies: number;
};

export type DescriptionBlock =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'steps'; readonly steps: readonly TaskStep[] };

/** A new description, and the step in it that changed. */
export type StepChange = {
  readonly description: string;
  readonly step?: TaskStep | undefined;
};

/** A bullet, a number or a box that a person pasted before the words. */
const listMark =
  /^[ \t]*(?:(?:[-+*•]|\d{1,9}[.)])[ \t]+)?(?:\[([ xX]?)\](?:[ \t]+|$))?/;

export function taskSteps(description: string): readonly TaskStep[] {
  const steps = description.split('\n').flatMap((content, line) => {
    const match = stepLine.exec(content);
    return match
      ? [{ line, text: match[3]?.trim() ?? '', done: match[2] !== ' ' }]
      : [];
  });
  const copies = Map.groupBy(steps, (step) => step.text);
  return steps.map((step) => {
    const same = copies.get(step.text) ?? [];
    return { ...step, copy: same.indexOf(step), copies: same.length };
  });
}

/** The words and the steps of a description, in their order. */
export function descriptionBlocks(
  description: string,
): readonly DescriptionBlock[] {
  const known = new Map(
    taskSteps(description).map((step) => [step.line, step]),
  );
  const blocks: DescriptionBlock[] = [];
  let words: string[] = [];
  let steps: TaskStep[] = [];
  function end() {
    if (steps.length) blocks.push({ kind: 'steps', steps });
    const first = words.findIndex((word) => word.trim());
    if (first >= 0)
      blocks.push({
        kind: 'text',
        text: words.slice(first).join('\n').trimEnd(),
      });
    words = [];
    steps = [];
  }
  for (const [line, content] of description.split('\n').entries()) {
    const step = known.get(line);
    if (step) {
      if (words.some((word) => word.trim())) end();
      words = [];
      steps.push(step);
    } else {
      if (steps.length && content.trim()) end();
      words.push(content);
    }
  }
  end();
  return blocks;
}

/**
 * Finds a step in a description that can be newer. Its words and its number
 * among the steps with the same words name it. When their count changed, it
 * is not clear which one it is.
 */
function findStep(description: string, { text, copy, copies }: TaskStep) {
  const same = taskSteps(description).filter((step) => step.text === text);
  return same.length === copies ? same[copy] : undefined;
}

/** Changes the line of a step, or answers null when the step is not clear. */
function changeStep(
  description: string,
  step: TaskStep,
  change: (content: string) => string | null,
): StepChange | null {
  const found = findStep(description, step);
  if (!found) return null;
  const lines = description.split('\n');
  const next = change(lines[found.line] ?? '');
  const changed = lines
    .toSpliced(found.line, 1, ...(next === null ? [] : [next]))
    .join('\n');
  return {
    description: changed,
    step:
      next === null
        ? undefined
        : taskSteps(changed).find(({ line }) => line === found.line),
  };
}

export const setStepDone = (
  description: string,
  step: TaskStep,
  done: boolean,
) =>
  changeStep(description, step, (content) =>
    content.replace(/\[[ xX]\]/, done ? '[x]' : '[ ]'),
  );

/** The words that a step keeps of a typed text. */
export const stepWords = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Gives a step other words. A step with no words goes away. */
export const setStepText = (
  description: string,
  step: TaskStep,
  text: string,
) =>
  changeStep(description, step, (content) => {
    const words = stepWords(text);
    return words === ''
      ? null
      : content.replace(
          stepLine,
          (_whole, before: string, mark: string) =>
            `${before}${mark}] ${words}${content.endsWith('\r') ? '\r' : ''}`,
        );
  });

const indentOf = (content: string | undefined) =>
  /^[ \t]*/.exec(content ?? '')?.[0] ?? '';

/**
 * Adds a step for each line of the text, after the last step and the lines
 * that belong to it.
 */
export function addSteps(description: string, text: string): StepChange {
  const added = text.split('\n').flatMap((content) => {
    const mark = listMark.exec(content)?.[1] ?? ' ';
    const words = content.replace(listMark, '').trim();
    return words ? `- [${/x/i.test(mark) ? 'x' : ' '}] ${words}` : [];
  });
  if (!added.length) return { description };
  if (!description.trim()) return { description: added.join('\n') };
  const last = taskSteps(description).at(-1);
  if (!last)
    return { description: [description.trimEnd(), ...added].join('\n') };
  const lines = description.split('\n');
  const indent = indentOf(lines[last.line]);
  let end = last.line + 1;
  while (lines[end]?.trim() && indentOf(lines[end]).length > indent.length)
    end += 1;
  return {
    description: lines
      .toSpliced(end, 0, ...added.map((step) => indent + step))
      .join('\n'),
  };
}

export type StepKey = { readonly key: number; readonly text: string };

/**
 * Gives each step a key that it keeps in the next description, so a field with
 * typed words stays with its step. Steps with the same words around a change
 * keep their keys. Between them, a step with other words takes the key of the
 * one in its place, when no step was added or removed there.
 */
export function stepKeys(
  known: readonly StepKey[],
  steps: readonly TaskStep[],
): readonly StepKey[] {
  let next = Math.max(-1, ...known.map(({ key }) => key)) + 1;
  const size = Math.min(known.length, steps.length);
  let start = 0;
  while (start < size && known[start]?.text === steps[start]?.text) start += 1;
  let end = 0;
  while (
    end < size - start &&
    known.at(-1 - end)?.text === steps.at(-1 - end)?.text
  )
    end += 1;
  const between = known.slice(start, known.length - end);
  const added = steps.length - known.length;
  return steps.map(({ text }, index) => {
    let kept: StepKey | undefined;
    if (index < start || !added) kept = known[index];
    else if (index >= steps.length - end) kept = known[index - added];
    else {
      const at = between.findIndex((step) => step.text === text);
      if (at >= 0) [kept] = between.splice(at, 1);
    }
    return { key: kept?.key ?? next++, text };
  });
}
