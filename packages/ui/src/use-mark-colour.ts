import { useCallback, useSyncExternalStore, type RefObject } from 'react';
import { hsvToColour, readColour } from './colour-value.ts';
import type { MarkTone } from './identity-classes.ts';

/** The theme variable behind the fill of each tone. */
export const markToneVariable: Readonly<Record<MarkTone, string>> = {
  neutral: '--notes-surface-active',
  violet: '--color-live-0',
  blue: '--color-live-1',
  amber: '--color-live-2',
  rose: '--color-live-3',
  green: '--color-live-4',
  indigo: '--color-live-5',
};

/** Before the mark is on the page, no theme gives its colour. */
const middleGrey = hsvToColour({ hue: 0, saturation: 0, brightness: 50 });

const themeAttributes = ['data-theme', 'style'];

function followTheme(changed: () => void): () => void {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, {
    attributeFilter: themeAttributes,
  });
  return () => observer.disconnect();
}

/**
 * The colour of a mark as `#rrggbb`, also for a tone of the theme.
 *
 * A tone has another value on each theme, so the hook reads the one in force
 * at `place`, the element that holds the mark.
 */
export function useMarkColour(
  tone: MarkTone | `#${string}`,
  place: RefObject<HTMLElement | null>,
): string {
  const read = useCallback((): string => {
    const own = readColour(tone);
    if (own !== null) return own;
    const named = Object.entries(markToneVariable).find(
      ([name]) => name === tone,
    );
    const value =
      place.current === null || named === undefined
        ? ''
        : getComputedStyle(place.current).getPropertyValue(named[1]);
    return readColour(value) ?? middleGrey;
  }, [tone, place]);
  return useSyncExternalStore(followTheme, read);
}
