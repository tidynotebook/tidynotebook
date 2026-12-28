/**
 * The presentation of the navigation drawer.
 *
 * Below `md` the drawer is an overlay that covers the whole height of the
 * screen, from the top edge and over the header, so no band of the page shows
 * above it. From `md` up the panel starts below the header in both modes.
 *
 * When the drawer fits beside the note, the person also decides whether it
 * is there at all and how wide it is. A collapsed drawer leaves the frame
 * the way a closed overlay does, so nothing inside it stays in the tab order.
 * The widths come from `./frame-size.ts`.
 *
 * The panel is the chrome plane, and its right edge is the hairline of a
 * group that already differs in fill. Its text is the ink of the page, because
 * every row inside it reads the one row recipe and states its own colour.
 *
 * The rule lives here so a unit test can hold it: a closed overlay must leave
 * the tab order and the accessibility tree, not only move off the screen.
 */
import { frameSidebarClass, transitionPanel } from '@tidynotebook/ui';
import type { PanelSize } from './frame-size.ts';

/**
 * The classes of the navigation drawer.
 *
 * `open` is the overlay that the header button controls.
 * `size.collapsed` is the choice a person made for the wide frame, which the
 * overlay ignores: a phone reaches the tree through the overlay alone.
 */
export function drawerClassName(
  open: boolean,
  size: PanelSize,
  narrowFrame = false,
): string {
  const base = `fixed bottom-0 left-0 top-0 z-50 flex ${frameSidebarClass} ui-phone-drawer coarse:max-md:w-full touch-pan-y touch-pinch-zoom flex-row border-r border-edge-subtle coarse:max-md:border-r-0 bg-surface text-strong md:top-frame-header ${transitionPanel}`;
  // The shell makes the closing drawer inert while visibility follows the slide.
  const overlay = open ? 'translate-x-0' : '-translate-x-full max-md:invisible';
  if (narrowFrame)
    return `${base} ${open ? 'translate-x-0' : 'invisible -translate-x-full'}`;
  const wide = size.collapsed
    ? 'md:invisible md:-translate-x-full'
    : 'md:visible md:translate-x-0';
  return `${base} md:z-40 ${overlay} ${wide}`;
}

/** The fixed top and footer surround the one scroll region. */
export const drawerPanelClassName = 'ui-sidebar-panel';

/**
 * The classes of the box that scrolls the tree inside the drawer panel.
 *
 * A browser reads `touch-action` only up to the nearest box that scrolls, so
 * this box repeats the rule of the drawer. Without it, the browser takes a
 * swipe to the left that starts on the tree.
 */
export const drawerTreeClassName =
  'ui-sidebar-tree ui-drawer-scroll touch-pan-y touch-pinch-zoom';

/**
 * The classes of the calendar view inside the drawer panel.
 *
 * The month keeps its own height inside the shared tree scroll region.
 */
export const drawerCalendarClassName = 'flex-1';
