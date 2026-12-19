import type { LocalStore, ReviewRecord } from '@tidynotebook/sync';
import { useState, useEffect } from 'react';

/** The Reviews that wait for one note, and a way to read them again. */
export function useReviews(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
  fileId: string,
): readonly ReviewRecord[] {
  const [reviews, setReviews] = useState<readonly ReviewRecord[]>([]);

  useEffect(() => {
    if (store === null || accountId === null) {
      setReviews([]);
      return;
    }
    const activeStore = store;
    const activeAccount = accountId;
    let cancelled = false;
    const read = async (): Promise<void> => {
      try {
        const found = await activeStore.listReviews(
          activeAccount,
          workspaceId,
          fileId,
        );
        if (!cancelled) setReviews(found);
      } catch {
        // A Review is an aid. A failed read leaves the note as it is, and
        // the next change of the store reads again.
      }
    };
    void read();
    const unsubscribe = activeStore.subscribe((change) => {
      if (
        change.accountId === activeAccount &&
        change.workspaceId === workspaceId &&
        (change.fileId === null || change.fileId === fileId) &&
        (change.kind === 'review' || change.kind === 'reset')
      )
        void read();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [store, accountId, workspaceId, fileId]);

  return reviews;
}
