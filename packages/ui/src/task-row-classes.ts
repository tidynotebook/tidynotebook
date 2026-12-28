import { menuSurfaceClassName } from './control-classes.ts';

/**
 * The form of a task, as classes. It has the columns of a task row, and it
 * grows into the gutter of the page by its own padding. So each word of a row
 * keeps its place when a form replaces the row. Under touch the text fields
 * hold the padding of the row, so the box takes it too.
 */
export const taskFormClassNames = {
  card: 'relative -mx-3 px-3 pb-3 outline-edge-line!',
  /** The form in the place of a row, which holds the list spacing. */
  edit: '-my-1 pt-1',
  add: 'pt-3 coarse:pt-1',
  words: 'flex items-start gap-3',
  editWords: 'pt-list-row coarse:pt-0',
  check:
    'flex h-5 w-4 shrink-0 items-center coarse:box-content coarse:pt-touch-row',
  // Fainter than the box of a task, because a person cannot press it.
  newBox: 'size-4 rounded-sm border border-edge-line',
  fields: 'flex min-w-0 flex-1 flex-col gap-0.5 coarse:gap-0',
  // The description has no button beside it, so it takes that room too.
  description: '-me-10 coarse:-me-12',
  // An empty place, so a press goes to the description.
  rowEnd: 'invisible',
  /**
   * The details and the actions share one line. The actions go below when the
   * details need the room, and always on a phone, so a longer date does not
   * change the height of the form there.
   */
  foot: 'flex flex-wrap items-end gap-x-1 md:ps-4 max-md:contents',
  // At the top of the line, because a touch button is higher than a detail.
  facts: '-mt-0.5 max-w-full self-start max-md:ps-4 coarse:mt-0',
  // The room at the end of a row, so the details wrap at the same place. On a
  // line with the actions it takes no room.
  factsOfRow: 'pe-row-end md:-me-row-end',
  /** The row also has the picture of another person at its end. */
  factsOfOther: 'pe-person-row-end md:-me-person-row-end',
  factList:
    'flex flex-wrap gap-x-4 gap-y-2 pt-2 pb-1 ps-3 text-secondary text-muted max-md:pb-3 coarse:pt-1',
  // The row does not show the last detail, so it can use the room at the end.
  lastFact: 'flex min-w-0 max-md:-me-8',
  // On a phone the actions stay in view below a long description.
  rest: 'flex grow flex-wrap items-center gap-x-1 text-secondary md:ps-3 max-md:sticky max-md:bottom-0 max-md:z-10 max-md:bg-card-raised max-md:pt-1',
  more: 'flex gap-x-4 empty:hidden max-md:ps-control-surface',
  buttons: 'ms-auto shrink-0',
  button:
    'relative h-compact-control! coarse:h-9! coarse:px-3! coarse:before:absolute coarse:before:inset-x-0 coarse:before:-inset-y-1',
  // Below the form, so a message moves no row.
  messages: `absolute inset-x-0 top-full z-20 empty:hidden ${menuSurfaceClassName(true)}`,
} as const;

/**
 * A detail of a task that a person can change in the form, as classes. It has
 * the size of the detail in a row, and its surface and its touch target are
 * pseudo-elements, so a detail keeps its place when its row becomes a form.
 */
export const taskControlSurface =
  'isolate after:absolute after:-inset-x-control-surface after:-inset-y-0.5 after:-z-10 after:rounded-md after:bg-hover/60 row-hover-text hover:after:bg-hover active:after:bg-active aria-expanded:after:bg-active aria-expanded:row-active-text focus-visible:outline-none! focus-visible:after:focus-outline forced-colors:after:outline-1 forced-colors:focus-visible:after:outline-2';

/** The same detail on the `property` size of a button. */
export const taskControlClassName = `relative h-auto! max-w-full px-0! bg-transparent! ${taskControlSurface} coarse:before:start-0 coarse:before:-inset-y-3!`;

/** The words of a detail that goes to a second line, as it does in a row. */
export const taskControlWordsClassName = 'block whitespace-normal text-start';

/**
 * The icon of a detail. Its line is 1 px at this size, as the line of a larger
 * icon, and it stands on the centre of the capital letters.
 */
export const taskDetailIconClassName =
  'size-icon-property shrink-0 -translate-y-px stroke-2';

/** The bell is narrower than the other icons, so its number stands closer. */
export const taskBellIconClassName = `${taskDetailIconClassName} -me-hairline`;

/** The line of details in a row, at the distance that it has in the form. */
export const taskFactsClassName = 'pt-1 text-secondary text-muted empty:hidden';

export const taskTitleMatchClasses = {
  mirror:
    'pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap wrap-anywhere text-body text-strong coarse:pt-touch-row',
  // The negative margin cancels the highlight padding so the mirror keeps the textarea's text layout.
  match:
    '-mx-hairline box-decoration-clone rounded-sm bg-accent-match px-hairline text-accent-match-text',
};
