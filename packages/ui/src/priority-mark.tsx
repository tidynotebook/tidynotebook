import type { ReactNode } from 'react';
import { priorityMarkAttributes } from './icon-grid.ts';
import { transitionBuild } from './motion.ts';

type Priority = 1 | 2 | 3 | 4;

const colors = {
  1: 'text-danger',
  2: 'text-priority-two',
  3: 'text-muted',
  4: 'text-strong',
} as const;

/**
 * The foot of the lowest arrow. The arrows stand on the centre of a capital
 * letter, to a quarter of a pixel, and each one has the same part of a pixel,
 * so a person can count them on a screen with one device pixel for a CSS pixel.
 */
const lowest = { 1: 11.625, 2: 9.625, 3: 8.625, 4: 0 } as const;

/** Three arrows for P1, two for P2 and one for P3. P4 is an empty place. */
export function PriorityMark({
  priority,
  builds = false,
}: {
  readonly priority: Priority;
  /** Whether the arrows arrive one after the other, for a new priority. */
  readonly builds?: boolean;
}): ReactNode {
  const count = 4 - priority;
  return (
    <svg
      className={`h-priority-mark w-priority-mark shrink-0 ${colors[priority]}`}
      {...priorityMarkAttributes}
    >
      {Array.from({ length: count }, (_, step) => (
        <path
          key={step}
          className={builds ? transitionBuild[step] : undefined}
          d={`M.75 ${String(lowest[priority] - 3 * step)}l3.75-2 3.75 2`}
        />
      ))}
    </svg>
  );
}

/**
 * The arrows and the name of a priority. It has the same width for each one,
 * so a change moves nothing beside it.
 */
export function PriorityLabel({
  priority,
  builds = false,
}: {
  readonly priority: Priority;
  readonly builds?: boolean;
}): ReactNode {
  return (
    <span
      className={`flex w-priority-label shrink-0 items-center gap-1 text-secondary tabular-nums ${colors[priority]} ${priority === 4 ? 'justify-center' : ''}`}
    >
      {priority !== 4 && (
        <PriorityMark key={priority} priority={priority} builds={builds} />
      )}
      P{priority}
    </span>
  );
}
