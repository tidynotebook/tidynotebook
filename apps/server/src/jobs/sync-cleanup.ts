/**
 * Composition-bound sync retention cleanup job.
 *
 * Removes expired snapshots with their items and change records older than 90
 * days. Revisions, contents, receipts, and purge markers are left alone, so
 * saved history stays valid beyond the event window. Then it brings the words
 * of each workspace up to its notes, so a word goes soon after its last note.
 */
import type { WorkspaceStoreHandle } from '@tidynotebook/storage-server';

export function createSyncCleanup(
  store: Pick<WorkspaceStoreHandle, 'cleanupSync' | 'settleSearchWords'>,
  stopped: () => boolean = () => false,
): (now?: Date) => Promise<{
  expiredSnapshots: number;
  oldChanges: number;
}> {
  return async (now = new Date()) => {
    const removed = await store.cleanupSync(now);
    await store.settleSearchWords(stopped);
    return removed;
  };
}
