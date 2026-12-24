/**
 * The steps of a task: the Markdown check boxes in its description, such as
 * `- [ ] Book the hall`. The description stays the one place that holds them,
 * so each device, export and integration keeps them as text.
 */

export type TaskStep = {
  /** The line of the description that holds the step. */
  readonly line: number;
  readonly text: string;
  readonly done: boolean;
};

export type DescriptionBlock =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'steps'; readonly steps: readonly TaskStep[] };

const stepLine =
  /^([ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+\[)([ xX])\](?:[ \t]+(.*?))?[ \t\r]*$/;

/** A bullet, a number or a box that a person pasted before the words. */
const listMark =
  /^[ \t]*(?:(?:[-+*•]|\d{1,9}[.)])[ \t]+)?(?:\[[ xX]?\](?:[ \t]+|$))?/;

function stepOf(content: string, line: number): TaskStep | null {
  const match = stepLine.exec(content);
  return match && { line, text: match[3] ?? '', done: match[2] !== ' ' };
}

export function taskSteps(description: string): readonly TaskStep[] {
  return description
    .split('\n')
    .flatMap((content, line) => stepOf(content, line) ?? []);
}

/** The words and the steps of a description, in their order. */
export function descriptionBlocks(
  description: string,
): readonly DescriptionBlock[] {
  const blocks: DescriptionBlock[] = [];
  let words: string[] = [];
  let steps: TaskStep[] = [];
  function end() {
    if (steps.length) blocks.push({ kind: 'steps', steps });
    const text = words.join('\n').replace(/^\s*\n|\s+$/g, '');
    if (text) blocks.push({ kind: 'text', text });
    words = [];
    steps = [];
  }
  for (const [line, content] of description.split('\n').entries()) {
    const step = stepOf(content, line);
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

/** The description with no steps, for a place that counts them. */
export function descriptionWords(description: string): string {
  return descriptionBlocks(description)
    .flatMap((block) => (block.kind === 'text' ? block.text : []))
    .join('\n');
}

/**
 * Changes the line of a step. The description can be newer than the step, so
 * the line is found by its words when it moved. A step that is gone changes
 * nothing.
 */
function changeStep(
  description: string,
  step: TaskStep,
  change: (content: string) => string | null,
): string {
  const lines = description.split('\n');
  const same = (content: string | undefined, line: number) =>
    content !== undefined && stepOf(content, line)?.text === step.text;
  const line = same(lines[step.line], step.line)
    ? step.line
    : lines.findIndex(same);
  const content = lines[line];
  if (content === undefined) return description;
  const next = change(content);
  return lines.toSpliced(line, 1, ...(next === null ? [] : [next])).join('\n');
}

export const setStepDone = (
  description: string,
  step: TaskStep,
  done: boolean,
) =>
  changeStep(description, step, (content) =>
    content.replace(/\[[ xX]\]/, done ? '[x]' : '[ ]'),
  );

/** Gives a step other words. A step with no words goes away. */
export const setStepText = (
  description: string,
  step: TaskStep,
  text: string,
) =>
  changeStep(description, step, (content) => {
    const words = text.replace(/\s+/g, ' ').trim();
    return words === ''
      ? null
      : content.replace(
          stepLine,
          (_whole, before: string, mark: string) =>
            `${before}${mark}] ${words}`,
        );
  });

/** Adds a step for each line of the text, after the last step. */
export function addSteps(description: string, text: string): string {
  const added = text.split('\n').flatMap((content) => {
    const words = content.replace(listMark, '').trim();
    return words ? `- [ ] ${words}` : [];
  });
  if (!added.length) return description;
  if (!description.trim()) return added.join('\n');
  const lines = description.trimEnd().split('\n');
  const last = taskSteps(description).at(-1);
  const indent = (last && /^[ \t]*/.exec(lines[last.line] ?? '')?.[0]) ?? '';
  return lines
    .toSpliced(
      last ? last.line + 1 : lines.length,
      0,
      ...added.map((step) => indent + step),
    )
    .join('\n');
}
