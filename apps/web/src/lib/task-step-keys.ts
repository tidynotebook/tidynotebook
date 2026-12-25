/**
 * The keys of the steps on the screen. A field with typed words stays with its
 * step, and keeps the focus, when another device changes the description.
 */
import { descriptionBlocks, type TaskStep } from './task-steps.ts';

type StepKey = {
  readonly key: number;
  readonly list: number;
  readonly text: string;
};

export type KeyedBlock =
  | { readonly kind: 'text'; readonly key: string; readonly text: string }
  | {
      readonly kind: 'steps';
      readonly key: string;
      readonly steps: readonly {
        readonly key: number;
        readonly step: TaskStep;
      }[];
    };

export type KeyedDescription = {
  readonly description: string;
  readonly keys: readonly StepKey[];
  readonly blocks: readonly KeyedBlock[];
};

/**
 * The known step of each step. Steps with the same words around a change stay
 * the same. Between them, a step with other words is the one in its place,
 * when no step was added or removed there.
 */
function knownSteps(known: readonly StepKey[], steps: readonly TaskStep[]) {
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
    if (index < start || !added) return known[index];
    if (index >= steps.length - end) return known[index - added];
    const at = between.findIndex((step) => step.text === text);
    return at < 0 ? undefined : between.splice(at, 1)[0];
  });
}

/** The words and the steps of a description, with the keys of the one before. */
export function keyedDescription(
  description: string,
  known: readonly StepKey[] = [],
): KeyedDescription {
  const blocks = descriptionBlocks(description);
  const kept = knownSteps(
    known,
    blocks.flatMap((block) => (block.kind === 'steps' ? block.steps : [])),
  );
  let nextKey = Math.max(-1, ...known.map(({ key }) => key)) + 1;
  let nextList = Math.max(-1, ...known.map(({ list }) => list)) + 1;
  const lists = new Set<number>();
  const keys: StepKey[] = [];
  return {
    description,
    keys,
    blocks: blocks.map((block, index): KeyedBlock => {
      if (block.kind === 'text')
        return { kind: 'text', key: `text ${index}`, text: block.text };
      const before = kept.slice(keys.length, keys.length + block.steps.length);
      const list =
        before.find((step) => step && !lists.has(step.list))?.list ??
        nextList++;
      lists.add(list);
      return {
        kind: 'steps',
        key: `steps ${list}`,
        steps: block.steps.map((step, at) => {
          const key = before[at]?.key ?? nextKey++;
          keys.push({ key, list, text: step.text });
          return { key, step };
        }),
      };
    }),
  };
}
