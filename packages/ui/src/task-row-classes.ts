/**
 * The editor that replaces a task row, as classes. Its card goes into the
 * gutter of the page by its own padding, the way the fill of a selected row
 * does, so the task box and the title keep their place. Above and below the
 * text it has the padding of the row. Under touch the text fields hold that
 * padding, so the box takes it too. The options start at the text.
 */
export const taskRowEditClassNames = {
  card: '-mx-2 narrow-coarse:-mx-3',
  text: 'px-2 narrow-coarse:px-3 py-list-row coarse:py-0',
  check: 'flex shrink-0 self-start coarse:py-touch-row',
  options: 'narrow-coarse:ps-1',
  optionStrip: 'ps-8 pe-2 coarse:py-0',
  // The touch target goes over the lower padding of the name.
  description: 'coarse:-mt-2',
} as const;

export const taskTitleMatchClasses = {
  mirror:
    'pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap wrap-anywhere text-body text-strong coarse:py-touch-row',
  // The negative margin cancels the highlight padding so the mirror keeps the textarea's text layout.
  match:
    '-mx-hairline box-decoration-clone rounded-sm bg-accent-match px-hairline text-accent-match-text',
};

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
