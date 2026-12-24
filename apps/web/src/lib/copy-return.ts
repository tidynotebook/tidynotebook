/**
 * What a tab does for its copy when the person leaves the page and comes back.
 *
 * A tab that comes back to the screen asks for a pass. The focus of the window
 * alone is not enough: a browser gives a tab that becomes visible again only
 * the visibility event, so a person who returns to the tab would otherwise wait
 * for the safety interval. One return often sends both events, and a person who
 * moves between two windows returns again soon, so the bound in `focus-pass.ts`
 * holds the ask to one pass for each quiet period.
 */
import { createFocusPass } from './focus-pass.ts';

export type CopyReturnPorts = {
  readonly check: {
    readonly read: () => void;
    readonly restart: () => void;
  };
  readonly hold: { readonly restart: () => void };
  /** Asks the engine of this tab for a pass. */
  readonly requestSync: () => void;
  /** Asks the tab that reads the feed for a pass. */
  readonly requestPull: () => void;
  readonly now: () => number;
};

export type CopyReturn = {
  /** The window has the focus again. */
  readonly focused: () => void;
  readonly visibility: (visible: boolean) => void;
  /** The person comes back after a long time away. */
  readonly afterLong: () => void;
};

export function createCopyReturn({
  check,
  hold,
  requestSync,
  requestPull,
  now,
}: CopyReturnPorts): CopyReturn {
  const focusPass = createFocusPass();
  const focused = (): void => {
    if (focusPass.ask(now())) requestSync();
  };
  return {
    focused,
    visibility: (visible) => {
      if (visible) focused();
      // Another tab can read the feed for this one, so the time that a return
      // starts from is read again before this tab rests.
      else check.read();
    },
    // A browser can freeze a hidden tab for days. The return checks the copy
    // before it counts as current, whatever the focus bound says.
    afterLong: () => {
      check.restart();
      hold.restart();
      focusPass.ask(now());
      requestSync();
      requestPull();
    },
  };
}
