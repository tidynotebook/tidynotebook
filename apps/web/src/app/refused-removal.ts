/**
 * The account whose data the browser did not remove at the sign-out.
 *
 * The device keeps it in the record of that sign-out, so the sign-in page of
 * each tab knows it, also after a reload. The next sign-in clears that record.
 */
import { useSyncExternalStore } from 'react';
import {
  isAccountLeft,
  pageRefusal,
  removedWork,
  removedWorkKey,
} from './kept-account.ts';
import { readStored, writeStored } from './stored-value.ts';

const listeners = new Set<() => void>();

function tellListeners(): void {
  for (const listener of listeners) listener();
}

function namedAccount(): string | null {
  const record = readStored(removedWorkKey);
  if (record !== null && record !== removedWork) return record;
  // A sign-in in another tab changes the record.
  const refusal = pageRefusal.current;
  return refusal?.record === record ? refusal.accountId : null;
}

/** Null also when the account is open again, because its data is then in use. */
export function refusedRemoval(): string | null {
  const accountId = namedAccount();
  return accountId !== null && isAccountLeft(accountId) ? accountId : null;
}

/** Says that the browser kept a part of the data of an account that left. */
export function noteRefusedRemoval(accountId: string): void {
  if (!isAccountLeft(accountId)) return;
  writeStored(removedWorkKey, accountId);
  const record = readStored(removedWorkKey);
  pageRefusal.current = record === accountId ? null : { accountId, record };
  tellListeners();
}

/** The data is gone or in use again, or the person closed the message. */
export function forgetRefusedRemoval(): void {
  if (refusedRemoval() !== null) writeStored(removedWorkKey, removedWork);
  pageRefusal.current = null;
  tellListeners();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export const useRefusedRemoval = (): string | null =>
  useSyncExternalStore(subscribe, refusedRemoval);
