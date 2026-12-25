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
  /** Its number in the list of all steps. */
  readonly index: number;
  /** Which of the steps with the same words this is. */
  readonly copy: number;
  /** How many steps have these words. */
  readonly copies: number;
};

export type DescriptionBlock =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'steps'; readonly steps: readonly TaskStep[] };

export type StepChange = {
  readonly description: string;
  /** The step that changed, as the new description has it. */
  readonly step?: TaskStep | undefined;
  /** What the person must know, because the step was not found. */
  readonly message?: string | undefined;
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
  return steps.map((step, index) => {
    const same = copies.get(step.text) ?? [];
    return { ...step, index, copy: same.indexOf(step), copies: same.length };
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

/** Puts lines in the place of `removed` lines. The first one is the step. */
function replaceLines(
  description: string,
  at: number,
  removed: number,
  lines: readonly string[],
): StepChange {
  const changed = description
    .split('\n')
    .toSpliced(at, removed, ...lines)
    .join('\n');
  return {
    description: changed,
    step: lines.length
      ? taskSteps(changed).find(({ line }) => line === at)
      : undefined,
  };
}

const lineAt = (description: string, line: number) =>
  description.split('\n')[line] ?? '';

export function setStepDone(
  description: string,
  step: TaskStep,
  done: boolean,
): StepChange {
  const found = findStep(description, step);
  if (!found)
    return {
      description,
      message: `The step "${step.text}" changed or is gone, so nothing was saved.`,
    };
  const content = lineAt(description, found.line);
  return replaceLines(description, found.line, 1, [
    content.replace(/\[[ xX]\]/, done ? '[x]' : '[ ]'),
  ]);
}

/** The words that a step keeps of a typed text. */
export const stepWords = (text: string) => text.replace(/\s+/g, ' ').trim();

const indentOf = (content: string | undefined) =>
  /^[ \t]*/.exec(content ?? '')?.[0] ?? '';

/** The line after a step and the lines that belong to it. */
function endOfStep(lines: readonly string[], step: TaskStep) {
  const depth = indentOf(lines[step.line]).length;
  let end = step.line + 1;
  while (lines[end]?.trim() && indentOf(lines[end]).length > depth) end += 1;
  return end;
}

/** Adds the words after the step that is there now, or where it was. */
function addStepNear(
  description: string,
  { index, done }: TaskStep,
  near: TaskStep | undefined,
  words: string,
): StepChange {
  const added = `- [${done ? 'x' : ' '}] ${words}`;
  const steps = taskSteps(description);
  const before = near ?? steps[Math.min(index, steps.length) - 1];
  const beside = before ?? steps[0];
  if (!beside) return addSteps(description, added);
  const lines = description.split('\n');
  return replaceLines(
    description,
    before ? endOfStep(lines, before) : beside.line,
    0,
    [indentOf(lines[beside.line]) + added],
  );
}

/**
 * Gives a step the typed words. A step with no words goes away. When the step
 * changed or went away on another device, the words become a new step beside
 * it, so the words of both persons stay.
 */
export function setStepWords(
  description: string,
  /** The step when the person started to type. */
  step: TaskStep,
  text: string,
  /** The step that is in its place now. */
  shown = step,
): StepChange {
  const words = stepWords(text);
  const found = findStep(description, step);
  if (found) {
    const content = lineAt(description, found.line);
    const line = content.replace(
      stepLine,
      (_whole, before: string, mark: string) =>
        `${before}${mark}] ${words}${content.endsWith('\r') ? '\r' : ''}`,
    );
    return replaceLines(description, found.line, 1, words ? [line] : []);
  }
  const near = findStep(description, shown);
  if (near?.text === words) return { description, step: near };
  const changed = `The step "${step.text}" changed or is gone`;
  if (!words)
    return {
      description,
      message: near && `${changed}, so it was not removed.`,
    };
  return {
    ...addStepNear(description, step, near, words),
    message:
      step.text && `${changed}. Your words are now a new step: "${words}"`,
  };
}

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
  if (!description.trim()) return replaceLines('', 0, 1, added);
  const last = taskSteps(description).at(-1);
  if (!last) {
    const words = description.trimEnd();
    return replaceLines(words, words.split('\n').length, 0, added);
  }
  const lines = description.split('\n');
  const indent = indentOf(lines[last.line]);
  return replaceLines(
    description,
    endOfStep(lines, last),
    0,
    added.map((step) => indent + step),
  );
}
