import { transitionSurface } from './motion.ts';
import { focusOutlineInset, forcedSelection } from './control-classes.ts';

/**
 * The appearance of one day of a month calendar, as classes.
 *
 * A day fills the width of its cell of the sidebar calendar and is 28 px
 * high on a desktop, the height of a row, and 32 px under touch. Seven cells
 * of 44 px do not fit the narrowest sidebar, and the target stays above the
 * 24 px minimum of WCAG 2.5.8. It takes `rounded-md` and the row hover. Every
 * state is a fact a person reads without colour alone (the accent is only for a
 * link, a focus ring, a caret and a selection):
 *
 * - `selected` is the day the keyboard stands on and the calendar opens. It
 *   takes the fill of a chosen row.
 * - `today` takes the resting edge of a control and the title weight, so it
 *   reads beside a selected day and on its own. Every other day keeps a
 *   transparent edge of the same width, so no day moves.
 * - `inMonth` false is a day of the month before or after, in muted text.
 *
 * The mark of a day that holds a note is `calendarNoteMarkClassName`.
 */
export function calendarDayClassName(options: {
  readonly selected: boolean;
  readonly today: boolean;
  readonly inMonth: boolean;
}): string {
  const text =
    options.selected || options.today
      ? 'text-strong'
      : options.inMonth
        ? 'text-ink'
        : 'text-muted';
  return [
    `ui-calendar-day h-compact-control coarse:h-touch-target p-0 relative inline-flex w-full cursor-pointer items-center justify-center rounded-md border ${options.selected || options.today ? 'text-label' : 'text-body'} tabular-nums ${transitionSurface} ${focusOutlineInset}`,
    options.today ? 'border-edge-line' : 'border-transparent',
    options.selected
      ? `bg-active ${forcedSelection}`
      : 'hover:bg-hover hover:text-strong',
    text,
  ].join(' ');
}

/**
 * One day of a week strip, as classes: the weekday, the number of the day and
 * a count, one below the other. `over` marks the day under dragged items.
 */
export function weekDayClassName(options: {
  readonly today: boolean;
  readonly over: boolean;
}): string {
  return [
    `flex h-16 w-full cursor-pointer flex-col items-center justify-center rounded-md border p-0 tabular-nums aria-disabled:cursor-default ${transitionSurface} ${focusOutlineInset}`,
    options.over
      ? `border-focus bg-active ${forcedSelection}`
      : `${options.today ? 'border-edge-line' : 'border-transparent'} hover:bg-hover`,
    options.today ? 'text-label text-strong' : 'text-body text-ink',
  ].join(' ');
}

/**
 * The mark under the number of a day that holds a note, as classes.
 *
 * A dot in the muted text colour, which the contrast test holds on every
 * surface a day sits on. It is a shape, so it needs no colour to be read, and
 * the name of the day states it to a person who cannot see it.
 */
export function calendarNoteMarkClassName(): string {
  return 'pointer-events-none absolute bottom-0.5 size-1 rounded-full bg-muted forced-colors:border forced-colors:border-current';
}
