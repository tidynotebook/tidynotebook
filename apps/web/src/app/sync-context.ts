import { createContext } from 'react';
import type { Freshness } from '../lib/freshness.ts';
import type { SyncState } from '../lib/sync-state.ts';
import type { SyncSession } from '../pwa/sync-session.ts';
import type { TabNotices } from '../pwa/notices.ts';

/** What the sync engine of the open workspace reports and accepts. */
export type SyncValue = {
  /** Where sync stands, as a typed value the view selects copy from. */
  readonly state: SyncState;
  /** The note the state speaks about, when the local list knew its name. */
  readonly noteName: string | null;
  /** Asks the engine for a pass without waiting for its interval. */
  readonly requestSync: () => void;
  /** Whether the notes on the screen are the notes of the server. */
  readonly freshness: Freshness;
};

export const SyncSessionContext = createContext<SyncSession | null>(null);

/** The notices of this tab and its account, or `null` before both exist. */
export const NoticesContext = createContext<TabNotices | null>(null);

/**
 * The default values are in `sync.ts`. A value import of `lib/sync-state.ts`
 * reaches the UI package, and it gives the development server a second copy of
 * these contexts after an edit of that package.
 */
export const SyncContext = createContext<SyncValue | null>(null);

/**
 * The ask for a pass alone. It never changes, so a screen that only asks,
 * such as the open note, renders nothing when the state of sync changes
 * (record 0175).
 */
export const SyncRequestContext = createContext<() => void>(() => {});

/**
 * The freshness alone, so the open note renders again only when the notes
 * stop or start being current, and not on every change of sync.
 */
export const FreshnessContext = createContext<Freshness | null>(null);
