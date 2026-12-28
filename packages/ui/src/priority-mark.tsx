import type { ReactNode } from 'react';
import { priorityMarkAttributes } from './icon-grid.ts';

type Priority = 1 | 2 | 3 | 4;

const colors = {
  1: 'text-danger',
  2: 'text-priority-two',
  3: 'text-muted',
  4: 'text-muted',
} as const;

/** Three arrows for P1, two for P2 and one for P3. P4 is an empty place. */
export function PriorityMark({
  priority,
}: {
  readonly priority: Priority;
}): ReactNode {
  const count = 4 - priority;
  // The distance of 4 px puts each arrow on the same part of a pixel.
  const arrows = Array.from(
    { length: count },
    (_, i) => `M.75 ${String(11.5 - 2 * count + 4 * i)}l3.75-3 3.75 3`,
  );
  return (
    <svg
      className={`h-priority-mark w-priority-mark shrink-0 ${colors[priority]}`}
      {...priorityMarkAttributes}
    >
      <path d={arrows.join('')} />
    </svg>
  );
}

/**
 * The arrows and the name of a priority. It has the same width for each one,
 * so a change moves nothing beside it.
 */
export function PriorityLabel({
  priority,
}: {
  readonly priority: Priority;
}): ReactNode {
  return (
    <span
      className={`flex w-priority-label shrink-0 items-center justify-center gap-1 text-secondary tabular-nums ${colors[priority]}`}
    >
      {priority !== 4 && <PriorityMark priority={priority} />}P{priority}
    </span>
  );
}

/**
 * The priority at the end of a task row. P4 is an empty place, and an editor
 * holds the same place with no priority, so no name gets another width.
 *
 * On a phone the actions button has the end of the first line. The priority is
 * then below it, on the last line, or before it in a row of one line.
 */
export function RowPriority({
  priority = 4,
  isBelow = false,
}: {
  readonly priority?: Priority;
  readonly isBelow?: boolean;
}): ReactNode {
  return (
    <span
      className={`w-priority-label shrink-0 self-start ${isBelow ? 'max-md:absolute max-md:right-0 max-md:bottom-list-row coarse:max-md:bottom-touch-row' : ''}`}
    >
      {priority !== 4 && (
        <>
          <span className="sr-only">Priority </span>
          <PriorityLabel priority={priority} />
        </>
      )}
    </span>
  );
}
