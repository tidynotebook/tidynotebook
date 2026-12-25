/**
 * The account that the tabs of this browser have open.
 *
 * The device keeps one name for all tabs. A sign-in writes the account, and a
 * sign-out writes that there is none, so each other tab knows that it must
 * leave. A session that only ended writes nothing. The value stays in storage,
 * because a tab that sleeps hears no event and looks when it wakes.
 */
import {
  endingAccount,
  keptAccountId,
  openAccountKey,
  rememberAccount,
} from '../app/kept-account.ts';
import { readStored, writeStored } from '../app/stored-value.ts';
import { forgetTabRecords } from '../lib/account-records.ts';
import { endLeftSession } from './end-session.ts';

const accountClosed = 'notesapp:account-closed';

/**
 * Closes the account in every tab and ends its session. Without a connection
 * the session ends later, and until then no request of the app uses it.
 */
export function closeAccount(): void {
  rememberAccount(null);
  writeStored(openAccountKey, endingAccount);
  window.dispatchEvent(new Event(accountClosed));
  forgetTab();
  endLeftSession().catch(() => {});
}

function forgetTab(): void {
  try {
    forgetTabRecords();
  } catch {
    // A tab with no storage holds nothing.
  }
}

/** Whether the tabs of this browser went on without this account. */
function isLeft(accountId: string): boolean {
  const open = readStored(openAccountKey);
  // The kept account settles a value that an older version did not write.
  return open !== null && open !== accountId && keptAccountId() !== accountId;
}

/** Calls `leave` one time, when the tabs went on without the account. */
function watch(
  accountId: string,
  leave: () => void,
  signal: AbortSignal,
  ownTab: boolean,
): void {
  if (signal.aborted) return;
  const stop = new AbortController();
  const listening = { signal: AbortSignal.any([signal, stop.signal]) };
  const look = (): void => {
    if (!isLeft(accountId)) return;
    stop.abort();
    leave();
  };
  if (ownTab) window.addEventListener(accountClosed, look, listening);
  window.addEventListener('storage', look, listening);
  window.addEventListener('pageshow', look, listening);
  window.addEventListener('focus', look, listening);
  document.addEventListener('visibilitychange', look, listening);
  look();
}

/**
 * Calls `leave` one time when another tab closed the account of this one.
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
  watch(
    accountId,
    () => {
      forgetTab();
      leave();
    },
    signal,
    false,
  );
}

/**
 * Calls `stop` one time when the account closes in any tab, also in this one,
 * where the sign-out removes the data of the account after the call.
 */
export function onAccountClosed(
  accountId: string,
  stop: () => void,
  signal: AbortSignal,
): void {
  watch(accountId, stop, signal, true);
}
