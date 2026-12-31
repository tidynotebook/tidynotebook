import { useEffect, useRef, type RefObject } from 'react';
import { focusPlace } from '../../lib/focus-place.ts';

/**
 * Moves the focus to the next link when the button of a revoked one goes.
 * After the last link the list is hidden and takes no focus, so the page
 * gets it.
 */
export function useFocusAfterRevoke(
  rows: readonly unknown[],
  busy: string | null,
): {
  readonly content: RefObject<HTMLDivElement | null>;
  readonly revokedAt: RefObject<number | null>;
} {
  const content = useRef<HTMLDivElement | null>(null);
  const revokedAt = useRef<number | null>(null);
  useEffect(() => {
    const at = revokedAt.current;
    if (at === null || busy !== null) return;
    revokedAt.current = null;
    const left =
      content.current?.querySelectorAll<HTMLElement>('li button') ?? [];
    const next = left[Math.min(at, left.length - 1)];
    const main = content.current?.closest('main');
    if (next !== undefined) next.focus();
    else if (main) focusPlace(main);
  }, [rows, busy]);
  return { content, revokedAt };
}
