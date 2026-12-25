import {
  type FactStore,
  createFactStore,
  sameMembers,
} from '../../lib/fact-store.ts';
import type { NoteSaveReport } from '../../lib/save-state.ts';
import { createContext, useContext, useSyncExternalStore } from 'react';

export type LiveStatus = 'Live' | 'Reconnecting' | 'Offline';

export type NoteSaveChannel = {
  readonly report: FactStore<NoteSaveReport | null>;
  readonly connection: FactStore<LiveStatus | null>;
  readonly flushDraft: () => Promise<void>;
  readonly flushDraftForHandoff: () => Promise<void>;
  readonly registerDraftFlush: (
    flush: () => Promise<void>,
    handoff: () => Promise<void>,
  ) => () => void;
};

/** The channel outside a scope: no note, and nothing to flush. */
const noChannel: NoteSaveChannel = {
  report: createFactStore<NoteSaveReport | null>(null, sameMembers),
  connection: createFactStore<LiveStatus | null>(null, Object.is),
  flushDraft: () => Promise.resolve(),
  flushDraftForHandoff: () => Promise.resolve(),
  registerDraftFlush: () => () => {},
};

export const NoteSaveContext = createContext<NoteSaveChannel>(noChannel);

/**
 * Reads one fact of the open note, or of no note on another screen.
 *
 * `select` must answer a value that compares with `Object.is`, such as a
 * boolean or a string, so a reader renders only when that value changes.
 */
export function useNoteSaveFact<T>(
  select: (report: NoteSaveReport | null) => T,
): T {
  const { report } = useContext(NoteSaveContext);
  return useSyncExternalStore(report.subscribe, () => select(report.get()));
}

/** Writes the open editor buffer to the local draft store. */
export function useFlushNoteDraft(): () => Promise<void> {
  return useContext(NoteSaveContext).flushDraft;
}
