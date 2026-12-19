import type { Account } from '@tidynotebook/api-client';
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

export function rememberAccount(account: Account | null): void {
  try {
    if (account === null) window.localStorage.removeItem(cachedAccountKey);
    else window.localStorage.setItem(cachedAccountKey, JSON.stringify(account));
  } catch {
    // The live session remains usable when browser preference storage fails.
  }
}
