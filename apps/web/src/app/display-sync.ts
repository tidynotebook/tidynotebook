import { updatePreferences } from '@tidynotebook/api-client';
import type { DisplayPreferences } from '@tidynotebook/core';
import { followAccountDisplay } from '../lib/display-settings.ts';
import { onPageReturn } from '../lib/page-return.ts';
import { createUnsentDisplay } from '../lib/unsent-display.ts';
import { keptAccountId } from './kept-account.ts';
import { readStored } from './stored-value.ts';

const unsentStorageKey = 'notesapp.display-unsent';

/** The changes of this device that the account does not have yet. */
export const unsentDisplay = createUnsentDisplay({
  read: () => readStored(unsentStorageKey),
  write(source) {
    try {
      window.localStorage.setItem(unsentStorageKey, source);
      return true;
    } catch {
      return false;
    }
  },
  signedIn: keptAccountId,
  send: async (display) =>
    (
      await updatePreferences({
        body: { display },
        signal: AbortSignal.timeout(15_000),
      })
    ).data !== undefined,
  onReturn: onPageReturn,
});

/**
 * Paints the settings of the account and sends it what waits here. An account
 * that this device kept for a start with no connection has no settings.
 */
export function syncDisplay(stored: DisplayPreferences | undefined): void {
  if (stored !== undefined) followAccountDisplay(stored);
  unsentDisplay.resend();
}
