import type { ReactNode } from 'react';
import { priorityMarkAttributes } from './icon-grid.ts';
import { transitionBuild } from './motion.ts';

type Priority = 1 | 2 | 3 | 4;

const colors = {
  1: 'text-danger',
  2: 'text-priority-two',
  3: 'text-muted',
  4: 'text-muted',
} as const;

/** The distance between two arrows. Three of them are as high as a letter. */
const distance = 3;

/** One flat line for P4, which has no direction. Else one to three arrows. */
function linesOf(priority: Priority) {
  if (priority === 4) return ['M.6 7.5h5.8'];
  const above = 3 - priority;
  // The arrows stand on the centre of the capital letters. This part of a
  // pixel keeps them apart on a screen with one device pixel for a CSS pixel.
  const foot = 9.125 + (distance * above) / 2;
  return Array.from(
    { length: above + 1 },
    (_, step) => `M1 ${String(foot - distance * step)}l2.5-2.5 2.5 2.5`,
  );
}

/** Three arrows for P1, two for P2, one for P3 and a flat line for P4. */
export function PriorityMark({
  priority,
  color = colors[priority],
  builds = false,
}: {
  readonly priority: Priority;
  readonly color?: string;
  /** Whether the lines arrive one after the other, for a new priority. */
  readonly builds?: boolean;
}): ReactNode {
  return (
    <svg
      className={`h-priority-mark w-priority-mark shrink-0 ${color}`}
      {...priorityMarkAttributes}
    >
      {linesOf(priority).map((line, step) => (
        <path
          key={line}
          className={builds ? transitionBuild[step] : undefined}
          d={line}
        />
      ))}
    </svg>
  );
}

/**
 * The mark and the name of a priority. It has the same width for each one,
 * so a change moves nothing beside it.
 */
export function PriorityLabel({
  priority,
  isDone = false,
  builds = false,
}: {
  readonly priority: Priority;
  /** Whether the task is completed, so nothing asks for attention. */
  readonly isDone?: boolean;
  readonly builds?: boolean;
}): ReactNode {
  const color = colors[isDone ? 4 : priority];
  return (
    <span
      className={`flex w-priority-label shrink-0 items-center gap-1 text-secondary tabular-nums ${color}`}
    >
      <PriorityMark
        key={priority}
        priority={priority}
        color={color}
        builds={builds}
      />
      P{priority}
    </span>
  );
}
