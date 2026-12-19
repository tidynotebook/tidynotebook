import { useContext } from 'react';
import type { Freshness } from '../lib/freshness.ts';
import type { SyncSession } from '../pwa/sync-session.ts';
import type { TabNotices } from '../pwa/notices.ts';
import {
  type SyncValue,
  SyncSessionContext,
  NoticesContext,
  SyncContext,
  SyncRequestContext,
  FreshnessContext,
} from './sync-context.ts';

export function useTabNoticeStream(): TabNotices | null {
  return useContext(NoticesContext);
}

/** Reads the shared sync identity and running engines of this browser tab. */
export function useSyncSession(): SyncSession {
  const session = useContext(SyncSessionContext);
  if (session === null)
    throw new Error('The sync session provider is not available.');
  return session;
}

/** Reads the sync state of the open notes area. */
export function useSyncState(): SyncValue {
  return useContext(SyncContext);
}

/** Whether the notes on the screen are the notes of the server. */
export function useFreshness(): Freshness {
  return useContext(FreshnessContext);
}

/**
 * Asks the sync engine for a pass now.
 *
 * A screen calls this after it changed workspace state through the server, so
 * the local cache follows at once instead of at the next safety interval.
 */
export function useRequestSync(): () => void {
  return useContext(SyncRequestContext);
}
