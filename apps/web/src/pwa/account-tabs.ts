/**
 * The account that the tabs of this browser have open.
 *
 * The device keeps one name for all tabs. A sign-in writes the account, and a
 * sign-out writes that there is none, so each other tab knows that it must
 * leave. A session that only ended writes nothing. The value stays in storage,
 * because a tab that sleeps hears no event and looks when it wakes.
 */
import {
  isAccountLeft,
  openAccountKey,
  rememberAccount,
} from '../app/kept-account.ts';
import { readStored, writeStored } from '../app/stored-value.ts';

const noAccount = 'none';
/** As long as the other value, so a full storage takes it in its place. */
const noAccountAgain = 'gone';

/** Tells every tab that the person ended the account on this device. */
export function closeAccountInTabs(): void {
  rememberAccount(null);
  // The value stays from the last sign-out when a full storage refused the
  // account after it, and the other tabs hear only a change.
  const isClosed = readStored(openAccountKey) === noAccount;
  writeStored(openAccountKey, isClosed ? noAccountAgain : noAccount);
}

/**
 * Calls `leave` one time when the tabs went on without the account of this one.
 */
export function watchOpenAccount(
  accountId: string,
  leave: () => void,
  signal: AbortSignal,
): void {
  if (signal.aborted) return;
  const stop = new AbortController();
  const listening = { signal: AbortSignal.any([signal, stop.signal]) };
  const look = (): void => {
    if (!isAccountLeft(accountId)) return;
    stop.abort();
    leave();
  };
  window.addEventListener('storage', look, listening);
  window.addEventListener('pageshow', look, listening);
  window.addEventListener('focus', look, listening);
  document.addEventListener('visibilitychange', look, listening);
  look();
}
