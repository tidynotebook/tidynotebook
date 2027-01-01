/**
 * The last note work of a page that ends, in the browser settings. The local
 * store writes these records and takes them at its next open.
 */
import type { ExitCopies } from '@tidynotebook/storage-browser';
import { isWorkRemoved } from '../app/kept-account.ts';
import { readStored, writeStored } from '../app/stored-value.ts';

const prefix = 'notesapp.note-words:';

function keys(): readonly string[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(prefix));
  } catch {
    return [];
  }
}

export const exitCopies: ExitCopies = {
  all: () =>
    keys().flatMap((key) => {
      const value = readStored(key);
      return value === null ? [] : [{ key, value }];
    }),
  write: ({ accountId, workspaceId }, id, value) => {
    const key = `${prefix}${accountId}:${workspaceId}:${id}`;
    // A sign-out in another tab can keep the work, and then these words stay.
    if (!isWorkRemoved(accountId)) writeStored(key, value);
    return readStored(key) === null ? null : key;
  },
  remove: (key) => {
    localStorage.removeItem(key);
  },
  onWrite: (listener) => {
    const hear = ({ key, newValue }: StorageEvent): void => {
      if (newValue !== null && key?.startsWith(prefix) === true) listener();
    };
    window.addEventListener('storage', hear);
    return () => {
      window.removeEventListener('storage', hear);
    };
  },
};
