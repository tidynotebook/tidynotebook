import { mkdir, statfs } from 'node:fs/promises';
import type { AttachmentStore } from '@tidynotebook/storage-server';
import { mebibyte } from '../../config.ts';
import { drainArchiveDeletes } from '../../jobs/object-cleanup.ts';
import { StorageFullError } from '../../plugins/problem.ts';
import type { ArchiveJobs } from '../archive-jobs.ts';
import { archiveTooLarge, noRoom, withImportStorage } from './failures.ts';

/**
 * The free space that an import leaves on the storage volume.
 *
 * The volume also holds the attachments and, on a small installation, the
 * database, so an import never fills it.
 */
export const archiveDiskReserveBytes = 512 * mebibyte;

/**
 * Why a body is refused before it is read, or `null` (record 0170).
 *
 * A body longer than the bound is too large. A body that the storage volume,
 * less `archiveDiskReserveBytes` and less `otherJobBytes`, cannot hold has no
 * room. A body with no length could be as long as the bound, so the volume
 * must hold the bound for it.
 *
 * `otherJobBytes` is what the other running archive jobs stated when they
 * reserved, with the part that they already wrote and that the free space
 * already lacks. So the rule can refuse a body that fits, but two imports
 * never fill the volume together.
 */
export function bodyRoomRefusal(
  statedBytes: number | null,
  bodyBytes: number,
  freeBytes: number,
  otherJobBytes: number,
): 'too_large' | 'no_room' | null {
  if (statedBytes !== null && statedBytes > bodyBytes) return 'too_large';
  const wanted =
    (statedBytes ?? bodyBytes) + archiveDiskReserveBytes + otherJobBytes;
  return freeBytes < wanted ? 'no_room' : null;
}

/**
 * Refuses a body before it is read, by the rule of `bodyRoomRefusal`.
 *
 * It runs after the job is reserved, so the bodies of the other running
 * imports are in `otherJobBytes`.
 */
export async function checkBodyRoom(
  folder: string,
  statedBytes: number | null,
  bodyBytes: number,
  otherJobBytes: number,
): Promise<void> {
  const volume = await withImportStorage(async () => {
    await mkdir(folder, { recursive: true });
    return statfs(folder);
  });
  const refusal = bodyRoomRefusal(
    statedBytes,
    bodyBytes,
    volume.bavail * volume.bsize,
    otherJobBytes,
  );
  if (refusal === 'too_large') throw archiveTooLarge();
  if (refusal === 'no_room') throw noRoom();
}

/**
 * Refuses `bytes` that the store cannot take and still leave
 * `archiveDiskReserveBytes`. A store that states no bound takes them.
 */
export async function checkStoreRoom(
  attachments: AttachmentStore,
  bytes: number,
): Promise<void> {
  const room = await withImportStorage(() => attachments.objects.room());
  if (room !== null && room - archiveDiskReserveBytes < bytes) throw noRoom();
}

export async function checkImportStartRoom(
  attachments: AttachmentStore,
  bytes: number,
  jobs: ArchiveJobs,
  multipartDelayMs: number,
  reportFailure: () => void,
): Promise<void> {
  try {
    await checkStoreRoom(attachments, bytes);
  } catch (error) {
    if (!(error instanceof StorageFullError)) throw error;
    const budgetMs = 2_000;
    const signal = AbortSignal.timeout(budgetMs);
    await jobs
      .runObjectCleanup(
        () =>
          drainArchiveDeletes(attachments.objects, jobs, {
            now: new Date(),
            budgetMs,
            signal,
            maxEntries: 16,
            reportFailure,
            multipartDelayMs,
          }),
        undefined,
        signal,
      )
      .catch(reportFailure);
    await checkStoreRoom(attachments, bytes);
  }
}
