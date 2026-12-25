/**
 * The keys of the steps on the screen. A field with typed words stays with its
 * step, and keeps the focus, when another device changes the description.
 */
import { matchSteps } from './task-step-match.ts';
import { descriptionBlocks, type TaskStep } from './task-steps.ts';

type StepKey = {
  readonly key: number;
  readonly list: number;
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

/** The words and the steps of a description, with the keys of the one before. */
export function keyedDescription(
  description: string,
  before?: Pick<KeyedDescription, 'description' | 'keys'>,
): KeyedDescription {
  const blocks = descriptionBlocks(description);
  const known = before?.keys ?? [];
  const kept: (StepKey | undefined)[] = [];
  for (const [from, to] of matchSteps(before?.description ?? '', description))
    kept[to] = known[from];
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
      const first = keys.length;
      const list =
        kept
          .slice(first, first + block.steps.length)
          .find((step) => step && !lists.has(step.list))?.list ?? nextList++;
      lists.add(list);
      return {
        kind: 'steps',
        key: `steps ${list}`,
        steps: block.steps.map((step, at) => {
          const key = kept[first + at]?.key ?? nextKey++;
          keys.push({ key, list });
          return { key, step };
        }),
      };
    }),
  };
}
