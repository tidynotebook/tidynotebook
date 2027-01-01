import type { Account } from '@tidynotebook/api-client';
import { accountCacheName, accountRecord } from '../pwa/app-entries.ts';
import { readStored, writeStored } from './stored-value.ts';

const cachedAccountKey = 'notesapp.cached-account';

/** Names the account that the tabs of this browser have open. */
export const openAccountKey = 'notesapp.open-account';

/**
 * The value while the server can still know the session of a sign-out, and the
 * value after that. They have one length, so a full storage takes each of them
 * in the place of the other.
 */
const endingAccount = 'ends';
const noAccount = 'none';

/**
 * The key when a full storage refused that value. Only this page then knows the
 * fact, until another tab changes the key.
 */
let refused: { readonly key: string | null } | null = null;

/**
 * Says that the last sign-out removed the work too. It names the account only
 * while the browser refuses to remove a part of it (`refused-removal.ts`).
 */
export const removedWorkKey = 'notesapp.removed-work';
export const removedWork = 'yes';

/**
 * The account of that record when the storage refused its name, and the value
 * that the record had then. Only this page knows it.
 */
export const pageRefusal: {
  current: {
    readonly accountId: string;
    readonly record: string | null;
  } | null;
} = { current: null };

/** Whether the person deleted the account that this page had open last. */
export const deletedAccount = { isLast: false };

/**
 * Whether the person signed out and the server did not end the session yet.
 * The cookie then still names the account that left.
 */
export function endsAccount(): boolean {
  const key = readStored(openAccountKey);
  return key === endingAccount || (refused !== null && refused.key === key);
}

function noteRemovedWork(isRemoved: boolean): void {
  pageRefusal.current = null;
  if (isRemoved) writeStored(removedWorkKey, removedWork);
  else if (readStored(removedWorkKey) !== null)
    window.localStorage.removeItem(removedWorkKey);
}

/** Tells every tab that the person ended the account on this device. */
export function leaveAccount(removesWork = false): void {
  // The other tabs know this before they hear that the account left.
  noteRemovedWork(removesWork);
  rememberAccount(null);
  writeStored(openAccountKey, endingAccount);
  const key = readStored(openAccountKey);
  refused = key === endingAccount ? null : { key };
}

/** Tells every tab that the server ended the session of the last account. */
export function sessionEnded(): void {
  refused = null;
  writeStored(openAccountKey, noAccount);
}

/** The account that the server named in this page, and the key after that. */
let opened: {
  readonly accountId: string;
  readonly key: string | null;
} | null = null;

/** The account that this device kept, so its session is probably alive. */
export function keptAccountId(): string | null {
  try {
    const kept: unknown = JSON.parse(readStored(cachedAccountKey) ?? 'null');
    return kept !== null &&
      typeof kept === 'object' &&
      'accountId' in kept &&
      typeof kept.accountId === 'string'
      ? kept.accountId
      : null;
  } catch {
    return null;
  }
}

export async function cachedAccount(): Promise<Account | null> {
  try {
    const source = window.localStorage.getItem(cachedAccountKey);
    if (source === null) return null;
    const { readCachedAccount } = await import('../lib/cached-account.ts');
    return readCachedAccount(source);
  } catch {
    return null;
  }
}

/** Tells the worker whose item a share is. */
async function tellWorker(accountId: string): Promise<void> {
  const cache = await window.caches.open(accountCacheName);
  await cache.put(accountRecord, new Response(accountId));
}

/** Keeps the account that the server named and names it to every tab. */
export function openAccount(account: Account): void {
  // An answer from before the sign-out does not open the account again.
  if (endsAccount()) return;
  const { accountId } = account;
  rememberAccount(account);
  writeStored(openAccountKey, accountId);
  noteRemovedWork(false);
  deletedAccount.isLast = false;
  // A full storage keeps the old value, which says nothing of this sign-in.
  opened = { accountId, key: readStored(openAccountKey) };
}

/** Whether the tabs of this browser went on without this account. */
export function isAccountLeft(accountId: string): boolean {
  if (endsAccount()) return true;
  const key = readStored(openAccountKey);
  if (key === null || key === accountId) return false;
  return opened?.accountId === accountId
    ? key !== opened.key
    : // The kept account settles a value that an older version did not write.
      keptAccountId() !== accountId;
}

/** Whether the sign-out of the account took this record off the device. */
export const isRecordGone = (accountId: string, key: string): boolean =>
  readStored(key) === null && isAccountLeft(accountId);

/**
 * Whether the sign-out of the account also removed its work and its news. They
 * can still come after a sign-out that keeps them, and not after this one.
 */
export const isWorkRemoved = (accountId: string): boolean =>
  readStored(removedWorkKey) !== null && isAccountLeft(accountId);

/**
 * Writes a record of an account. A late answer does not bring back a record
 * that the sign-out removed, and a record that stayed takes its last changes.
 */
export function writeRecord(
  accountId: string,
  key: string,
  value: string,
): void {
  if (!isRecordGone(accountId, key)) writeStored(key, value);
}

export function rememberAccount(account: Account | null): void {
  // An answer from before the sign-out does not open the account again.
  if (account !== null && endsAccount()) return;
  // With no answer here, the page asks whose item it is.
  tellWorker(account?.accountId ?? '').catch(() => {});
  try {
    if (account === null) window.localStorage.removeItem(cachedAccountKey);
    else window.localStorage.setItem(cachedAccountKey, JSON.stringify(account));
  } catch {
    // The live session remains usable when browser preference storage fails.
  }
}
