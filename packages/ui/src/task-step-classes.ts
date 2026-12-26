/**
 * A step in the details of a task, as classes. Under touch the words have the
 * padding of a touch row, so the slot of the box, the plus or the link starts
 * at their first line.
 */
export const taskStepClassNames = {
  mark: 'box-content flex h-5 min-w-4 shrink-0 items-center justify-center self-start coarse:py-touch-row',
  // The words that a person cannot change.
  words:
    'min-w-0 flex-1 wrap-anywhere text-secondary text-strong coarse:py-touch-row',
} as const;
