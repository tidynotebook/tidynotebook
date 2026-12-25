import type { ReactNode } from 'react';
import { Inline } from '@tidynotebook/ui';
import { useFreshness } from '../app/sync.ts';
import { freshnessLine, freshnessPhoneLine } from '../lib/freshness.ts';
import { relativeTime } from '../lib/relative-time.ts';
import { syncDotClassName } from '../lib/sync-state.ts';
import { useNow } from './now.ts';

/**
 * The header words that say the notes on the screen can be behind the
 * server. The header shows on every screen and at every width, so the words
 * reach a person whose sidebar is closed.
 */
export function FreshnessBadge({
  dotOnPhone,
}: {
  /** A phone shows the dot alone, because the row needs the space. */
  readonly dotOnPhone: boolean;
}): ReactNode {
  const freshness = useFreshness();
  const now = useNow();
  const at =
    freshness.kind === 'stale' && freshness.currentAt !== null
      ? freshness.currentAt
      : null;
  const line = freshnessLine(
    freshness,
    at === null ? '' : relativeTime(at, now),
  );
  const phoneLine = dotOnPhone
    ? ''
    : freshnessPhoneLine(
        freshness,
        at === null ? '' : relativeTime(at, now, 'narrow'),
      );
  return (
    <Inline
      as="span"
      gap={2}
      role="status"
      aria-live="polite"
      className="shrink-0 text-secondary text-muted empty:hidden"
      data-freshness={freshness.kind}
    >
      {line === null ? null : (
        <>
          <span className={syncDotClassName('pending')} aria-hidden="true" />
          <span className="whitespace-nowrap max-md:hidden">{line}</span>
          {phoneLine === line ? null : (
            <span className="sr-only md:hidden">{line}</span>
          )}
          {phoneLine === '' ? null : (
            <span
              className="whitespace-nowrap md:hidden"
              aria-hidden={phoneLine === line ? undefined : 'true'}
            >
              {phoneLine}
            </span>
          )}
        </>
      )}
    </Inline>
  );
}
