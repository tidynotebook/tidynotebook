/**
 * The state of the side panel of the frame.
 *
 * `frame-size.ts` holds the bands and the saved choice of the device. This
 * module joins them with the screen on which a person opened the panel.
 */
import type { FramePage } from '../lib/breadcrumb.ts';
import { sidePanelShown, type PanelSize, type SideBand } from './frame-size.ts';

/** The longest time between the two taps of a double tap on iOS. */
const secondTapMs = 350;

/**
 * The screen that keeps an open panel. A task list keeps it while a person
 * selects other tasks in it, also a task of another workspace.
 */
export function sideScreenOf(
  page: FramePage | null,
  list: string | undefined,
  pathname: string,
) {
  return page === 'tasks' ? 'tasks/' + (list ?? '') : pathname;
}

export function sidePanelTitle(page: FramePage | null) {
  if (page === 'tasks') return 'Task details';
  return page === 'note' ? 'Note details' : 'On this page';
}

export function sidePanelState({
  band,
  drawer,
  left,
  right,
  available,
  openedHere,
}: {
  band: SideBand;
  /** The left sidebar is a drawer over the page. */
  drawer: boolean;
  left: PanelSize;
  right: PanelSize;
  /** The page fills the panel. */
  available: boolean;
  openedHere: boolean;
}) {
  const overlay = band === 'sheet';
  const visible = available && sidePanelShown(band, right, openedHere);
  // In the medium band the left sidebar steps aside while the panel is open,
  // and comes back as it was when the panel closes.
  const leftStepsAside =
    band === 'medium' && visible && !drawer && !left.collapsed;
  return {
    overlay,
    visible,
    sheetOpen: overlay && visible,
    leftStepsAside,
    left: leftStepsAside ? { ...left, collapsed: true } : left,
  };
}

/**
 * What a drag of the panel edge stores. Only the wide band keeps a collapse,
 * because a shorter band opens the panel for one screen.
 */
export function sidePanelResize(
  band: SideBand,
  saved: PanelSize,
  next: PanelSize,
): { readonly store: PanelSize; readonly close: boolean } {
  if (band === 'wide') return { store: next, close: false };
  return {
    store: { ...next, collapsed: saved.collapsed },
    close: next.collapsed,
  };
}

/**
 * Whether a click is the second tap of a double tap whose first tap opened the
 * sheet. It falls on the sheet or its scrim and must not act there. A click
 * from the keyboard has no `detail`.
 */
export function isSecondTap(
  click: { readonly detail: number; readonly timeStamp: number },
  openedAt: number,
) {
  return click.detail !== 0 && click.timeStamp - openedAt <= secondTapMs;
}
