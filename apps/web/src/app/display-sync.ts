import { updatePreferences, type Preferences } from '@tidynotebook/api-client';
import { afterLast } from '../lib/after-last.ts';
import { showDisplay } from '../lib/display-settings.ts';
import { accountFamily } from '../lib/imported-themes.ts';
import { onPageReturn } from '../lib/page-return.ts';
import { createUnsentDisplay } from '../lib/unsent-display.ts';
import { keptAccountId } from './kept-account.ts';
import { isConfirmedAccount } from './shown-account.ts';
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
  isConfirmed: isConfirmedAccount,
  async send(display) {
    const { data, error } = await updatePreferences({
      body: { display },
      signal: AbortSignal.timeout(15_000),
    });
    if (data !== undefined) return 'stored';
    return error.status === 400 ? 'refused' : 'failed';
  },
  afterChanges: afterLast(300),
  onReturn: onPageReturn,
});

/** Paints the settings in force on a family and sends what waits here. */
export function syncDisplay(
  { display, themes }: Preferences,
  familyId: string,
): void {
  showDisplay(display, accountFamily(themes, familyId));
  unsentDisplay.resend();
}
