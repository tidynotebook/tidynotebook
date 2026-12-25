import type { Account } from '@tidynotebook/api-client';
import { accountCacheName, accountRecord } from '../pwa/app-entries.ts';
import { readStored, writeStored } from './stored-value.ts';

const cachedAccountKey = 'notesapp.cached-account';

/** Names the account that the tabs of this browser have open. */
export const openAccountKey = 'notesapp.open-account';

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
  const { accountId } = account;
  rememberAccount(account);
  writeStored(openAccountKey, accountId);
  // A full storage keeps the old value, which says nothing of this sign-in.
  opened = { accountId, key: readStored(openAccountKey) };
}

/** Whether the tabs of this browser went on without this account. */
export function isAccountLeft(accountId: string): boolean {
  const key = readStored(openAccountKey);
  if (key === null || key === accountId) return false;
  return opened?.accountId === accountId
    ? key !== opened.key
    : // The kept account settles a value that an older version did not write.
      keptAccountId() !== accountId;
}

export function rememberAccount(account: Account | null): void {
  // With no answer here, the page asks whose item it is.
  tellWorker(account?.accountId ?? '').catch(() => {});
  try {
    if (account === null) window.localStorage.removeItem(cachedAccountKey);
    else window.localStorage.setItem(cachedAccountKey, JSON.stringify(account));
  } catch {
    // The live session remains usable when browser preference storage fails.
  }
}
