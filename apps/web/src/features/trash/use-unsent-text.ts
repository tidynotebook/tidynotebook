import { useEffect, useState } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import type { TrashItem } from '../../lib/trash-view.ts';

const none: ReadonlySet<string> = new Set();

/** The notes in Trash for which this device has text that was not sent. */
export function useUnsentText(
  store: LocalStore | null,
  accountId: string,
  workspaceId: string,
  items: readonly TrashItem[],
): ReadonlySet<string> {
  const [fileIds, setFileIds] = useState(none);
  useEffect(() => {
    if (store === null) return;
    let cancelled = false;
    const shown = items.map((item) => item.fileId);
    void store
      .waitingWords(accountId, workspaceId, shown)
      .then((notes) => {
        if (!cancelled) setFileIds(new Set(notes.map((note) => note.fileId)));
      })
      // The list stays correct without this detail.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [store, accountId, workspaceId, items]);
  return fileIds;
}
