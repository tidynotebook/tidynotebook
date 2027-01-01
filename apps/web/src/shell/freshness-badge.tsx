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
 *
 * The space is there also with no words, and the mark stands at its end, so
 * the controls beside it stay in their place.
 */
export function FreshnessBadge({
  markOnPhone,
}: {
  /** A phone shows the mark alone, because the name of a note needs the row. */
  readonly markOnPhone: boolean;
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
  const phoneLine = markOnPhone
    ? ''
    : freshnessPhoneLine(
        freshness,
        at === null ? '' : relativeTime(at, now, 'narrow'),
      );
  return (
    <Inline
      as="span"
      gap={2}
      align="center"
      justify="end"
      role="status"
      aria-live="polite"
      className="min-w-frame-status text-secondary text-muted max-md:min-w-1.5"
      data-freshness={freshness.kind}
    >
      {line === null ? null : (
        <>
          <span
            className={`truncate ${phoneLine === line ? '' : 'max-md:sr-only'}`}
          >
            {line}
          </span>
          {phoneLine === line || phoneLine === '' ? null : (
            <span className="truncate md:hidden" aria-hidden="true">
              {phoneLine}
            </span>
          )}
          <span className={syncDotClassName('pending')} aria-hidden="true" />
        </>
      )}
    </Inline>
  );
}
