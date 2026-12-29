import { useEffect, useState, type RefObject } from 'react';

/**
 * Whether a box scrolls, and whether a line of text is hidden below its visible
 * part. The space below the last line does not count.
 */
export function useHiddenEnd(place: RefObject<HTMLElement | null>): {
  readonly scrolls: boolean;
  readonly hidden: boolean;
} {
  const [scrolls, setScrolls] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const box = place.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const way = box.scrollHeight - box.clientHeight;
      setScrolls(way > 1);
      const line = parseFloat(getComputedStyle(box).lineHeight) || 0;
      setHidden(way - box.scrollTop > Math.max(1, line / 4));
    };
    const sizes = new ResizeObserver(measure);
    sizes.observe(box);
    for (const child of box.children) sizes.observe(child);
    box.addEventListener('scroll', measure, { passive: true });
    return () => {
      sizes.disconnect();
      box.removeEventListener('scroll', measure);
    };
  }, [place]);
  return { scrolls, hidden };
}
