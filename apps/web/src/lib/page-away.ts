/**
 * Hears a person who comes back after a long time away.
 *
 * A page is away while it is hidden, and also while its device sleeps. A
 * device that sleeps with the page on the screen sends no event, and its
 * timers rest, so the clock is the only sign. The page compares it at each
 * beat and at the first press or key, which can come before the next beat.
 */
import { resumeStartsCheck } from './freshness.ts';

/** How often a page on the screen notes that it is awake. */
const beatMs = 15_000;

export type AwayWatch = {
  /** The page is awake, and on the screen or not. */
  readonly look: (visible: boolean) => void;
  /** The last moment that the page was awake on the screen. */
  readonly seenAt: () => number;
};

export function createAwayWatch(
  now: () => number,
  returned: () => void,
): AwayWatch {
  let seenAt = now();
  let shown = true;
  return {
    look: (visible) => {
      const at = now();
      const long = resumeStartsCheck(at - seenAt);
      // A page that hides right after a sleep was still away.
      if (visible || (shown && !long)) seenAt = at;
      shown = visible;
      if (visible && long) returned();
    },
    seenAt: () => seenAt,
  };
}

const personEvents = ['focus', 'pointerdown', 'keydown'] as const;

/** Watches this page. `end` stops it and answers when it was last awake. */
export function watchPageAway(returned: () => void): {
  readonly end: () => number;
} {
  const watch = createAwayWatch(Date.now, returned);
  const look = (): void => {
    watch.look(document.visibilityState === 'visible');
  };
  look();
  const beat = window.setInterval(look, beatMs);
  document.addEventListener('visibilitychange', look);
  for (const name of personEvents) window.addEventListener(name, look, true);
  return {
    end: () => {
      window.clearInterval(beat);
      document.removeEventListener('visibilitychange', look);
      for (const name of personEvents)
        window.removeEventListener(name, look, true);
      return watch.seenAt();
    },
  };
}
