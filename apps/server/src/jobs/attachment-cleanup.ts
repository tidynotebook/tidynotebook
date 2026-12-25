/**
 * Composition-bound attachment cleanup job.
 *
 * Reclaims temporary and unreferenced finalized objects older than 24 hours.
 * Bytes that only a temporary object names wait longer.
 */
import type { AttachmentStore } from '@tidynotebook/storage-server';

export function createAttachmentCleanup(
  store: AttachmentStore,
): (now?: Date) => Promise<number> {
  return async (now = new Date()) => store.reclaimAttachments(now);
}
