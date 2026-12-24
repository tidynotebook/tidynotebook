import { useContext } from 'react';
import { currentFreshness, type Freshness } from '../lib/freshness.ts';
import { freeInput, type HeldInput } from '../lib/input-hold.ts';
import { startingSyncState } from '../lib/sync-state.ts';
import type { SyncSession } from '../pwa/sync-session.ts';
import type { TabNotices } from '../pwa/notices.ts';
import {
  type SyncValue,
  SyncSessionContext,
  NoticesContext,
  SyncContext,
  SyncRequestContext,
  FreshnessContext,
  InputHoldContext,
} from './sync-context.ts';

/** The value a component outside the providers reads. */
const startingSync: SyncValue = {
  state: startingSyncState,
  noteName: null,
  requestSync: () => {},
  freshness: currentFreshness,
  inputHold: freeInput,
};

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
  return useContext(SyncContext) ?? startingSync;
}

/** Whether the notes on the screen are the notes of the server. */
export function useFreshness(): Freshness {
  return useContext(FreshnessContext) ?? currentFreshness;
}

/** The hold of the input of the open workspace. */
export function useHeldInput(): HeldInput {
  return useContext(InputHoldContext) ?? freeInput;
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
