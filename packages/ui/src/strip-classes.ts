import { transitionSurface } from './motion.ts';
import { focusOutline, forcedSelection } from './control-classes.ts';

/**
 * The box of a row of small compact controls that scrolls sideways, as
 * classes.
 *
 * A row that can hold more controls than its width, such as the formatting
 * tools of a note, scrolls instead of hiding the rest in a menu, so every
 * control stays one press away and no list covers the text.
 *
 * A box that scrolls clips what reaches past it. The first control of the row
 * pulls its box into the gutter so its mark lands on the line of the text
 * (`edgeControlClassName`), and inside a scroller that pull is the part the
 * box cuts off. The scroller takes the pull instead: it grows by the pull on
 * both sides, so the first and the last mark land on the line. From the
 * medium width up a control is as small as its surface, and the focus outline
 * reaches four pixels past it, so the scroller grows four pixels more and
 * pads them back. Under touch the 44 px box already holds the outline.
 * `control-classes.test.ts` holds the strings to that arithmetic.
 */
export function controlStripClassName(): string {
  return 'flex items-center overflow-x-auto py-1';
}

/**
 * The appearance of one tab of a set of views, as classes.
 *
 * A tab chooses which view of one thing a panel shows, such as the changes
 * of a version or its preview in History. It reads as a chip: the text of a
 * control at the medium weight, `rounded-md`, the hover fill at rest and the
 * fill of a chosen row when its view shows, so the tab that is open is the one
 * mark of the set and no line is drawn under it. It is 28 px on a desktop and
 * 44 px under touch, like a row.
 */
export function tabClassName(options: { readonly selected: boolean }): string {
  return [
    `ui-button ui-compact h-compact-control px-3 coarse:h-touch-target narrow-coarse:px-4 inline-flex shrink-0 cursor-pointer items-center rounded-md text-label ${transitionSurface} ${focusOutline}`,
    options.selected
      ? `bg-active text-strong ${forcedSelection}`
      : 'text-muted hover:bg-hover hover:text-strong',
  ].join(' ');
}
