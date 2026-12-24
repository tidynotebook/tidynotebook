import { useEffect, useState } from 'react';
import type { LocalStore, LocalWorkspaceFiles } from '@tidynotebook/sync';
import { createCoalescedRead } from '../lib/coalesced-read.ts';
import { onWindowReturn } from '../lib/page-return.ts';
import {
  changesFiles,
  withChange,
  withFile,
  type ChangedFiles,
} from '../lib/workspace-files.ts';

/** The longest time that a visible page trusts the changes it heard. */
const fullReadMs = 30_000;

/** The files, and whether the device answered for this workspace. */
type ShownFiles = LocalWorkspaceFiles & { readonly isRead: boolean };

const noFiles: ShownFiles = {
  files: [],
  heldPaths: [],
  synced: false,
  isRead: false,
};

/**
 * The files of one workspace on this device, or none before the first read.
 *
 * A change of one file reads that file. A return to the window and an interval
 * read all files, because a browser can lose the message of another tab.
 */
export function useWorkspaceFiles(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
): ShownFiles {
  const [state, setState] = useState<{
    readonly store: LocalStore;
    readonly accountId: string;
    readonly workspaceId: string;
    readonly all: ShownFiles;
  } | null>(null);

  useEffect(() => {
    if (store === null || accountId === null) return;
    let stopped = false;
    let changed: ChangedFiles = 'all';
    let all: LocalWorkspaceFiles = noFiles;
    const show = (): void => {
      if (stopped) return;
      setState({
        store,
        accountId,
        workspaceId,
        all: { ...all, isRead: true },
      });
    };
    const read = createCoalescedRead(async () => {
      const taken = changed;
      changed = new Set();
      try {
        if (taken === 'all')
          all = await store.readWorkspaceFiles(accountId, workspaceId);
        else
          for (const fileId of taken)
            all = withFile(
              all,
              fileId,
              await store.readWorkspaceFiles(accountId, workspaceId, fileId),
            );
      } catch {
        // The files on the screen stay, and the next read takes all of them.
        changed = 'all';
      }
      show();
    });
    const readAll = (): void => {
      changed = 'all';
      read.ask();
    };
    readAll();
    const unsubscribe = store.subscribe((change) => {
      if (
        change.accountId !== accountId ||
        change.workspaceId !== workspaceId ||
        !changesFiles(change)
      )
        return;
      changed = withChange(changed, change);
      read.ask();
    });
    const stopReturns = onWindowReturn(readAll);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') readAll();
    }, fullReadMs);
    return () => {
      stopped = true;
      read.stop();
      unsubscribe();
      stopReturns();
      window.clearInterval(timer);
    };
  }, [store, accountId, workspaceId]);

  return state !== null &&
    state.store === store &&
    state.accountId === accountId &&
    state.workspaceId === workspaceId
    ? state.all
    : noFiles;
}
