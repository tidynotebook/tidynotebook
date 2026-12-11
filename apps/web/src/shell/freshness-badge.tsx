import type { ReactNode } from 'react';
import { Inline } from '@notesapp/ui';
import { useFreshness } from '../app.tsx';
import { freshnessLine } from '../lib/freshness.ts';
import { relativeTime } from '../lib/relative-time.ts';
import { syncDotClassName } from '../lib/sync-state.ts';
import { useNow } from './now.ts';

/**
 * The header words that say the notes on the screen can be behind the
 * server (record 0265). The header shows on every screen and at every width,
 * so the words reach a person whose sidebar is closed.
 */
export function FreshnessBadge(): ReactNode {
  const freshness = useFreshness();
  const now = useNow();
  const ago =
    freshness.kind === 'stale' && freshness.currentAt !== null
      ? relativeTime(freshness.currentAt, now)
      : '';
  const line = freshnessLine(freshness, ago);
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
          <span className="whitespace-nowrap">{line}</span>
        </>
      )}
    </Inline>
  );
}
