import { horizontalScrollFadeClassName } from './scroll-fade-classes.ts';
import { menuSurfaceClassName } from './control-classes.ts';

/**
 * The form of a task, as classes. It has the columns of a task row, and it
 * grows into the gutter of the page by its own padding. So the box, the name
 * and the description keep their place when a form replaces a row. Under touch
 * the text fields hold the padding of the row, so the box takes it too.
 */
export const taskFormClassNames = {
  card: 'relative -mx-3 px-3 pb-2 data-text-focus:outline-edge-line coarse:pt-1',
  /** The form in the place of a row, which holds the list spacing. */
  edit: '-mt-1 pt-1 coarse:-mb-1',
  add: 'pt-3',
  words: 'flex items-start gap-3',
  editWords: 'pt-list-row coarse:pt-0',
  check:
    'flex h-5 w-4 shrink-0 items-center coarse:box-content coarse:pt-touch-row',
  // Fainter than the box of a task, because a person cannot press it.
  newBox: 'size-4 rounded-sm border border-edge-line',
  fields: 'flex min-w-0 flex-1 flex-col gap-0.5 coarse:gap-0',
  // On a phone the line stays in view below a long description. Its empty
  // part lets a press through, so the check keeps its touch area. With a large
  // text size the buttons go below the options.
  line: 'pointer-events-none *:pointer-events-auto flex items-center max-stacked:flex-wrap gap-2 ps-4 pt-1 coarse:pt-0 max-md:sticky max-md:bottom-0 max-md:z-10 bg-card-raised',
  // The touch target goes over the lower padding of the description.
  lineBelowDescription: 'coarse:-mt-2',
  strip: `min-w-0 flex-1 max-stacked:basis-full ps-1 ${horizontalScrollFadeClassName('raised-card')}`,
  chips:
    'flex h-8 items-center gap-2 overflow-x-auto overscroll-x-contain scroll-px-3 [scrollbar-width:none] *:max-w-none *:shrink-0 coarse:h-touch-target coarse:gap-1',
  marks: 'flex items-center gap-2 text-secondary text-muted coarse:gap-1',
  buttons: 'ms-auto flex shrink-0 items-center gap-1',
  submit:
    'relative h-compact-control! coarse:h-9! coarse:px-3! coarse:before:absolute coarse:before:inset-x-0 coarse:before:-inset-y-1',
  // Below the form, so a message moves no row.
  messages: `absolute inset-x-0 top-full z-20 empty:hidden ${menuSurfaceClassName(true)}`,
} as const;

/** A property of the form of a task, on the `property` size of a button. */
export const taskChipClassName =
  'h-6! px-2! hover:row-hover-text outline-1 -outline-offset-1 outline-edge-line focus-visible:focus-outline-inset! coarse:h-8! coarse:before:start-0 coarse:before:-inset-y-2! coarse:before:min-w-0!';

export const taskTitleMatchClasses = {
  mirror:
    'pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap wrap-anywhere text-body text-strong coarse:pt-touch-row',
  // The negative margin cancels the highlight padding so the mirror keeps the textarea's text layout.
  match:
    '-mx-hairline box-decoration-clone rounded-sm bg-accent-match px-hairline text-accent-match-text',
};
