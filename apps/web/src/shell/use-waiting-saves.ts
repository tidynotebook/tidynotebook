import { useEffect, useState } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { createCoalescedRead } from '../lib/coalesced-read.ts';

/** How many saves of one workspace this device still holds. */
export function useWaitingSaves(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
): number {
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (store === null || accountId === null) return;
    let stopped = false;
    const read = createCoalescedRead(async () => {
      const entries = await store.pending(accountId, workspaceId);
      if (!stopped) setWaiting(entries.length);
    });
    read.ask();
    const unsubscribe = store.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        ['queue', 'reset'].includes(change.kind)
      )
        read.ask();
    });
    return () => {
      stopped = true;
      read.stop();
      unsubscribe();
    };
  }, [store, accountId, workspaceId]);
  return waiting;
}
