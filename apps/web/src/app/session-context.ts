import { createContext } from 'react';
import type { Account, Preferences } from '@tidynotebook/api-client';

/** Where the session stands. */
export type SessionStatus = 'loading' | 'signed-in' | 'signed-out';

/** The signed-in account, or why there is none yet. */
export type SessionValue = {
  readonly status: SessionStatus;
  readonly account: Account | null;
  readonly error: string | null;
  /** The server named this account in this start, and not only the device. */
  readonly confirmed: boolean;
  /** The server ended the session. The person did not sign out here. */
  readonly ended: boolean;
  /** Reads the session again. A sign-in names the account that it opened. */
  readonly refresh: (accountId?: string) => void;
  /**
   * Reads the account again with no loading screen, so a lock or an unlock
   * changes the screen in place, and a gone session goes to sign-in.
   */
  readonly recheck: () => void;
  /** Settles when the session ended, or when the page states the failure. */
  readonly signOut: () => Promise<void>;
  /**
   * Takes the settings that the account answered after a write, so every
   * screen reads them at once and the next start reads them offline.
   */
  readonly adoptPreferences: (preferences: Preferences) => void;
  /** Applies a saved display name to the avatar and the cached account. */
  readonly adoptProfileName: (name: string) => void;
};

export const SessionContext = createContext<SessionValue>({
  status: 'loading',
  account: null,
  error: null,
  confirmed: false,
  ended: false,
  refresh: () => {},
  recheck: () => {},
  signOut: () => Promise.resolve(),
  adoptPreferences: () => {},
  adoptProfileName: () => {},
});
