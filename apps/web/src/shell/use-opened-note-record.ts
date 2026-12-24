import { useEffect } from 'react';
import type { recordOpenedNote } from '../lib/opened-notes.ts';

function recordOpen(...open: Parameters<typeof recordOpenedNote>): void {
  import('../lib/opened-notes.ts').then(
    (module) => module.recordOpenedNote(...open),
    () => {},
  );
}

/**
 * Records an open of a note after the first screen, which does not need the
 * record. An open that is not recorded changes only the order of two equal
 * results.
 */
export function useOpenedNoteRecord(
  accountId: string | null,
  workspaceId: string,
  fileId: string | null,
): void {
  useEffect(() => {
    if (accountId !== null && fileId !== null)
      recordOpen(accountId, workspaceId, fileId, Date.now());
  }, [accountId, workspaceId, fileId]);
}
