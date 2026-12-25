/**
 * How many notes this device sends again because the server lost their newest
 * words, for example after a restore from a backup.
 *
 * Any tab can find the loss, also for a workspace that is not open, so the
 * number stays in browser settings until the person closes the message.
 */
import { memberSettingsKey, readKeptSetting } from './member-settings.ts';

const keyOf = (accountId: string, workspaceId: string): string =>
  memberSettingsKey('returned-notes', accountId, workspaceId);

export function returnedNotes(accountId: string, workspaceId: string): number {
  const count = Number(readKeptSetting(keyOf(accountId, workspaceId)));
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

/** Browsers tell a change of a setting only to the other tabs. */
function change(key: string, count: number): void {
  try {
    if (count === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(count));
  } catch {
    // The notes go to the server also when no message can say so.
  }
  window.dispatchEvent(new Event('storage'));
}

export function addReturnedNotes(
  accountId: string,
  workspaceId: string,
  count: number,
): void {
  change(
    keyOf(accountId, workspaceId),
    returnedNotes(accountId, workspaceId) + count,
  );
}

export function forgetReturnedNotes(
  accountId: string,
  workspaceId: string,
): void {
  change(keyOf(accountId, workspaceId), 0);
}

export function onReturnedNotes(listener: () => void): () => void {
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

export function returnedNotesMessage(count: number): string {
  return count === 1
    ? 'The server did not have the newest words of 1 note. This device sends the note again.'
    : `The server did not have the newest words of ${String(count)} notes. This device sends these notes again.`;
}
