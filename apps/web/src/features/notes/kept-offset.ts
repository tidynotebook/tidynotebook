import { useLayoutEffect, useRef } from 'react';
import { scrollerOf } from '../../shell/row-window.ts';

/**
 * Where each list was scrolled to, for this session.
 *
 * The frame keeps one box that scrolls for every route, and a note route
 * leaves it at the top, so the offset is kept here and given back when the
 * list mounts again.
 */
const keptOffsets = new Map<string, number>();

/** Keeps the scroll offset of one list while it mounts. */
export function useKeptOffset(
  scopeKey: string,
  ready: boolean,
): (element: HTMLElement | null) => void {
  const elementRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!ready || element === null) return;
    const scroller = scrollerOf(element);
    if (scroller === null) return;
    const kept = keptOffsets.get(scopeKey);
    scroller.scrollTop = kept ?? 0;
    /** Keep the list scroll offset for this scope so a return restores it. */
    const remember = (): void => {
      keptOffsets.set(scopeKey, scroller.scrollTop);
    };
    scroller.addEventListener('scroll', remember, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', remember);
    };
  }, [scopeKey, ready]);
  return (element) => {
    elementRef.current = element;
  };
}
