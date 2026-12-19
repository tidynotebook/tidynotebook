import { useEffect, useMemo, useState } from 'react';
import { useSyncState } from '../app/sync.ts';
import { useOnline } from '../features/editor/save-status.tsx';
import {
  followLocalWaits,
  nextLocalDue,
  shownLocalNotes,
  syncHoldsSaves,
  type LocalWaits,
} from '../lib/local-badge.ts';
import type { NoteSummary } from '../lib/note-list.ts';

const noWaits: LocalWaits = new Map();

/**
 * The file ids of the notes whose tree row says Local.
 *
 * The waits live for the life of the tree, so a row that scrolls out of the
 * row window and back keeps the start of its wait.
 */
export function useLocalBadges(
  notes: readonly NoteSummary[],
): ReadonlySet<string> {
  const { state } = useSyncState();
  const holds = syncHoldsSaves(state, useOnline());
  const [waits, setWaits] = useState<LocalWaits>(noWaits);
  // Counts the timers that fired, so a wait that came due draws again.
  const [due, setDue] = useState(0);
  useEffect(() => {
    const now = Date.now();
    setWaits((previous) => followLocalWaits(previous, notes, now, holds));
  }, [notes, holds, due]);
  useEffect(() => {
    const next = nextLocalDue(waits);
    if (next === null) return;
    const timer = window.setTimeout(
      () => setDue((count) => count + 1),
      Math.max(0, next - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [waits, due]);
  return useMemo(() => shownLocalNotes(waits), [waits]);
}
