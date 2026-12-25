/**
 * The account that the tabs of this browser have open.
 *
 * The device keeps one name for all tabs. A sign-in writes the account, and a
 * sign-out writes that there is none, so each other tab knows that it must
 * leave. A session that only ended writes nothing. The value stays in storage,
 * because a tab that sleeps hears no event and looks when it wakes.
 */
import { keptAccountId, rememberAccount } from '../app/kept-account.ts';
import { readStored, writeStored } from '../app/stored-value.ts';

const openAccountKey = 'notesapp.open-account';
const noAccount = 'none';

/** Tells every tab that the person ended the account on this device. */
export function closeAccountInTabs(): void {
  rememberAccount(null);
  writeStored(openAccountKey, noAccount);
}

/** Whether the tabs of this browser went on without this account. */
function isLeft(accountId: string): boolean {
  const open = readStored(openAccountKey);
  // The kept account settles a value that an older version did not write.
  return open !== null && open !== accountId && keptAccountId() !== accountId;
}

/**
 * Calls `leave` one time when the tabs went on without the account of this one.
 * `confirmed` states that the server named the account in this start.
 */
export function watchOpenAccount(
  accountId: string,
  confirmed: boolean,
  leave: () => void,
  signal: AbortSignal,
): void {
  if (signal.aborted) return;
  if (confirmed && keptAccountId() === accountId)
    writeStored(openAccountKey, accountId);
  const stop = new AbortController();
  const listening = { signal: AbortSignal.any([signal, stop.signal]) };
  const look = (): void => {
    if (!isLeft(accountId)) return;
    stop.abort();
    leave();
  };
  window.addEventListener('storage', look, listening);
  window.addEventListener('pageshow', look, listening);
  window.addEventListener('focus', look, listening);
  document.addEventListener('visibilitychange', look, listening);
  look();
}
