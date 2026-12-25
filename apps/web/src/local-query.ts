import { useEffect, useRef, useState } from 'react';
import type { LocalChange, LocalStore } from '@tidynotebook/sync';
import { createCoalescedRead } from './lib/coalesced-read.ts';
import { onWindowReturn } from './lib/page-return.ts';

/** The result of one reactive durable local query. */
export type LocalQueryState<T> =
  | { readonly status: 'loading'; readonly value: T }
  | { readonly status: 'ready'; readonly value: T }
  | { readonly status: 'error'; readonly value: T };

/**
 * Runs a local query after matching committed changes, focus, and a safety
 * interval. The query reads IndexedDB again. An event is never treated as data.
 *
 * One query runs at a time, and the changes that arrive while it runs ask for
 * one more run after it (`lib/coalesced-read.ts`), so a burst of changes reads
 * twice and not once per change.
 */
export function useLocalQuery<T>(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string | null,
  query: (
    store: LocalStore,
    accountId: string,
    workspaceId: string,
  ) => Promise<T>,
  initial: T,
  accepts: (change: LocalChange) => boolean = () => true,
  fallbackMs = 30_000,
): LocalQueryState<T> {
  const queryRef = useRef(query);
  const acceptsRef = useRef(accepts);
  queryRef.current = query;
  acceptsRef.current = accepts;
  const [state, setState] = useState<LocalQueryState<T>>({
    status: 'loading',
    value: initial,
  });

  useEffect(() => {
    if (store === null || accountId === null || workspaceId === null) {
      setState({ status: 'ready', value: initial });
      return;
    }
    let current = true;
    const read = createCoalescedRead(async () => {
      try {
        const value = await queryRef.current(store, accountId, workspaceId);
        if (current) setState({ status: 'ready', value });
      } catch {
        if (current)
          setState((previous) => ({ status: 'error', value: previous.value }));
      }
    });
    read.ask();
    const unsubscribe = store.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        acceptsRef.current(change)
      )
        read.ask();
    });
    // A hidden tab shows nothing, and its return reads the store again.
    const stopReturns = onWindowReturn(read.ask);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') read.ask();
    }, fallbackMs);
    return () => {
      current = false;
      read.stop();
      unsubscribe();
      stopReturns();
      window.clearInterval(timer);
    };
  }, [store, accountId, workspaceId, initial, fallbackMs]);

  return state;
}
