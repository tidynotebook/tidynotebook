/**
 * The account whose data the browser did not remove at the sign-out.
 *
 * The device keeps it in the record of that sign-out, so the sign-in page of
 * each tab knows it, also after a reload. The next sign-in clears that record.
 */
import { useSyncExternalStore } from 'react';
import { isAccountLeft, removedWork, removedWorkKey } from './kept-account.ts';
import { readStored, writeStored } from './stored-value.ts';

/** The account when the storage refused the record. Only this page knows it. */
let unkept: string | null = null;

const listeners = new Set<() => void>();

export function refusedRemoval(): string | null {
  const kept = readStored(removedWorkKey);
  return kept === null || kept === removedWork ? unkept : kept;
}

/** Says that the browser kept a part of the data of an account that left. */
export function noteRefusedRemoval(accountId: string): void {
  // The account can be open again, and its data is then in use.
  if (!isAccountLeft(accountId)) return;
  writeStored(removedWorkKey, accountId);
  unkept = readStored(removedWorkKey) === accountId ? null : accountId;
  for (const listener of listeners) listener();
}

/** The data is gone, or the person closed the message. */
export function forgetRefusedRemoval(): void {
  if (refusedRemoval() === null) return;
  unkept = null;
  writeStored(removedWorkKey, removedWork);
  for (const listener of listeners) listener();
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
