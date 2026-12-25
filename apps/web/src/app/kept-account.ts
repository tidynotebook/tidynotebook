import type { Account } from '@tidynotebook/api-client';
import { accountCacheName, accountRecord } from '../pwa/app-entries.ts';
import { readStored } from './stored-value.ts';

const cachedAccountKey = 'notesapp.cached-account';

/** Names the account that the tabs of this browser have open. */
export const openAccountKey = 'notesapp.open-account';

/** The value while the server can still know the session of a sign-out. */
export const endingAccount = 'ending';

/**
 * Whether the person signed out and the server did not end the session yet.
 * The cookie then still names the account that left.
 */
export function endsAccount(): boolean {
  return readStored(openAccountKey) === endingAccount;
}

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
