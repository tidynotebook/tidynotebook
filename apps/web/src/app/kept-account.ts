import type { Account } from '@tidynotebook/api-client';
import { accountCacheName, accountRecord } from '../pwa/app-entries.ts';
import { readStored } from './stored-value.ts';

const cachedAccountKey = 'notesapp.cached-account';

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

let confirmedAccountId: string | null = null;

/** Keeps the account that the server named, or `null` until it names one. */
export function confirmAccount(accountId: string | null): void {
  confirmedAccountId = accountId;
}

/**
 * Whether the server named this account. Until then the cookie can belong to
 * another account, and that one would store what this page sends by itself.
 */
export const isConfirmedAccount = (accountId: string): boolean =>
  accountId === confirmedAccountId;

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
  // With no answer here, the page asks whose item it is.
  tellWorker(account?.accountId ?? '').catch(() => {});
  try {
    if (account === null) window.localStorage.removeItem(cachedAccountKey);
    else window.localStorage.setItem(cachedAccountKey, JSON.stringify(account));
  } catch {
    // The live session remains usable when browser preference storage fails.
  }
}
