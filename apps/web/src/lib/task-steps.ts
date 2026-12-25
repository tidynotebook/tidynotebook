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
};

export type DescriptionBlock =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'steps'; readonly steps: readonly TaskStep[] };

export type StepChange = {
  readonly description: string;
  /** What the person must know, because the step was not found. */
  readonly message?: string | undefined;
};

/** New lines in the place of `removed` lines. */
export type LineChange = {
  readonly description: string;
  readonly at: number;
  readonly removed: number;
  readonly added: number;
};

/** A bullet, a number or a box that a person pasted before the words. */
const listMark =
  /^[ \t]*(?:(?:[-+*•]|\d{1,9}[.)])[ \t]+)?(?:\[([ xX]?)\](?:[ \t]+|$))?/;

export function taskSteps(description: string): readonly TaskStep[] {
  return description.split('\n').flatMap((content, line) => {
    const match = stepLine.exec(content);
    if (!match) return [];
    const text = match[3]?.trim() ?? '';
    const done = match[2] !== ' ';
    return [{ line, text, done }];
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

/** Puts lines in the place of `removed` lines. */
const replaceLines = (
  description: string,
  at: number,
  removed: number,
  lines: readonly string[],
): LineChange => ({
  description: description
    .split('\n')
    .toSpliced(at, removed, ...lines)
    .join('\n'),
  at,
  removed,
  added: lines.length,
});

const lineAt = (description: string, line: number) =>
  description.split('\n')[line] ?? '';

/** Checks a step off, or takes the check back. */
export const checkStep = (
  description: string,
  { line }: TaskStep,
  done: boolean,
) =>
  replaceLines(description, line, 1, [
    lineAt(description, line).replace(/\[[ xX]\]/, done ? '[x]' : '[ ]'),
  ]).description;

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

/** Gives a step new words. A step with no words goes away. */
export function wordsOfStep(
  description: string,
  { line }: TaskStep,
  words: string,
): LineChange {
  const content = lineAt(description, line);
  const changed = content.replace(
    stepLine,
    (_whole, before: string, mark: string) =>
      `${before}${mark}] ${words}${content.endsWith('\r') ? '\r' : ''}`,
  );
  return replaceLines(description, line, 1, words ? [changed] : []);
}

/** Adds a step after `before`, or before the first step when there is none. */
export function stepBeside(
  description: string,
  before: TaskStep | undefined,
  words: string,
  done: boolean,
): LineChange {
  const added = `- [${done ? 'x' : ' '}] ${words}`;
  const beside = before ?? taskSteps(description)[0];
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
 * Adds a step for each line of the text, after the last step and the lines
 * that belong to it.
 */
export function addSteps(description: string, text: string): LineChange {
  const added = text.split('\n').flatMap((content) => {
    const mark = listMark.exec(content)?.[1] ?? ' ';
    const words = content.replace(listMark, '').trim();
    return words ? `- [${/x/i.test(mark) ? 'x' : ' '}] ${words}` : [];
  });
  if (!added.length) return replaceLines(description, 0, 0, []);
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
