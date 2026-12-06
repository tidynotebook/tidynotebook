/**
 * The cleanup of the object store (record 0192).
 *
 * The hourly run of `app.ts` scans a page of archive intakes and drains the
 * archive outbox. Once a day it removes other staged objects and scratch
 * files older than one day, including files left by interrupted requests.
 */
import { addAbortListener } from 'node:events';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  archiveImportPrefix,
  importIntakeFromKey,
  importKey,
  removeStaleObjects,
  deleteArchiveObject,
  stagingLifetimeMs,
  type CoordinationHandle,
  type ArchiveIntakeCandidate,
  type ObjectStore,
  type StaleObjectsRemoved,
} from '@notesapp/storage-server';

/** How often one process lists the store. */
export const objectCleanupIntervalMs = 24 * 60 * 60 * 1000;
const archiveDeleteBudgetMs = 60_000;
const archiveScanBudgetMs = 2_000;
const archiveActivityWaitMs = 10_000;
const archiveScanEntries = 100;
// Older replicas publish activity when a part finishes. Leave an hour for an
// in-flight part before treating storage that has reached its expiry as idle.
const archiveInactivityMs = stagingLifetimeMs + 60 * 60 * 1000;

export type ArchiveDeleteQueue = Pick<
  CoordinationHandle,
  'dueArchiveDeletes' | 'finishArchiveDelete' | 'retryArchiveDelete'
>;

export async function beforeAbort<T>(
  signal: AbortSignal,
  work: Promise<T>,
): Promise<T | undefined> {
  const stopped = Promise.withResolvers<undefined>();
  using _cancel = addAbortListener(signal, () => stopped.resolve(undefined));
  return await Promise.race([work, stopped.promise]);
}

export async function drainArchiveDeletes(
  objects: ObjectStore,
  pending: ArchiveDeleteQueue,
  options: {
    readonly now: Date;
    readonly budgetMs: number;
    readonly signal?: AbortSignal;
    readonly maxEntries?: number;
    readonly reportFailure?: (() => void) | undefined;
  },
): Promise<void> {
  const { now, budgetMs, maxEntries = Infinity, reportFailure } = options;
  const signal = options.signal ?? AbortSignal.timeout(budgetMs);
  const deadline = performance.now() + budgetMs;
  let remaining = maxEntries;
  const canRun = () =>
    !signal.aborted && remaining > 0 && performance.now() < deadline;
  while (canRun()) {
    const due = await pending.dueArchiveDeletes(now);
    if (due.length === 0) return;
    for (const entry of due) {
      if (!canRun()) return;
      remaining -= 1;
      try {
        await deleteArchiveObject(objects, entry);
        await pending.finishArchiveDelete(entry);
      } catch {
        reportFailure?.();
        await pending.retryArchiveDelete(entry, now);
      }
    }
  }
}

async function* listArchiveIntakes(
  objects: ObjectStore,
): AsyncGenerator<ArchiveIntakeCandidate | null> {
  for await (const upload of objects.listUploads(archiveImportPrefix)) {
    const intake = importIntakeFromKey(upload.key);
    yield intake && { ...intake, observedAt: upload.startedAt };
  }
  for await (const item of objects.list(archiveImportPrefix)) {
    const intake = importIntakeFromKey(item.key);
    yield intake && { ...intake, observedAt: item.modifiedAt };
  }
}

function createArchiveIntakeSweep(
  objects: ObjectStore,
  queue: CoordinationHandle['queueExpiredArchiveIntakes'],
  reportFailure?: () => void,
) {
  let scan = listArchiveIntakes(objects);
  let reading: ReturnType<typeof scan.next> | undefined;
  let checking: Promise<true> | undefined;

  async function finishCheck(): Promise<boolean> {
    if (checking === undefined) return true;
    if (
      !(await beforeAbort(AbortSignal.timeout(archiveActivityWaitMs), checking))
    )
      return false;
    checking = undefined;
    return true;
  }

  return async (now: Date): Promise<void> => {
    if (!(await finishCheck())) return;
    const signal = AbortSignal.timeout(archiveScanBudgetMs);
    const inactiveBefore = new Date(now.getTime() - archiveInactivityMs);
    const batch: ArchiveIntakeCandidate[] = [];
    try {
      for (
        let index = 0;
        index < archiveScanEntries && !signal.aborted;
        index += 1
      ) {
        const next = await beforeAbort(signal, (reading ??= scan.next()));
        if (next === undefined) break;
        reading = undefined;
        if (next.done) {
          scan = listArchiveIntakes(objects);
          break;
        }
        const intake = next.value;
        if (intake === null) continue;
        if (intake.observedAt > inactiveBefore) {
          batch.push(intake);
          continue;
        }
        const key = importKey(
          intake.workspaceId,
          intake.accountId,
          intake.importId,
        );
        // Persist the observation even if another replica runs the next cleanup.
        checking = objects
          .lastUploadActivity(key)
          .catch(() => now)
          .then((activity) =>
            queue(
              [
                activity !== null && activity > intake.observedAt
                  ? { ...intake, observedAt: activity }
                  : intake,
              ],
              now,
              inactiveBefore,
            ),
          )
          .catch(() => reportFailure?.())
          .then(() => true as const);
        if (!(await finishCheck())) break;
      }
    } catch (error) {
      reading = undefined;
      scan = listArchiveIntakes(objects);
      await queue(batch, now, inactiveBefore);
      throw error;
    }
    await queue(batch, now, inactiveBefore);
  };
}

/** What one run removed. */
export type ObjectCleanupRun = StaleObjectsRemoved & {
  /** The files of the scratch folder that it removed. */
  readonly files: number;
};

/** Removes each file of `folder` that was last written before `cutoff`. */
export async function removeStaleFiles(
  folder: string,
  cutoff: Date,
): Promise<number> {
  let names: string[];
  try {
    names = await readdir(folder);
  } catch {
    // A folder that is not there holds nothing to remove.
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    const path = join(folder, name);
    try {
      const found = await stat(path);
      if (!found.isFile() || found.mtime.getTime() >= cutoff.getTime())
        continue;
      await rm(path, { force: true });
      removed += 1;
    } catch {
      // A file that another run removed first needs no report.
    }
  }
  return removed;
}

/**
 * The job. It answers what it removed, or `null` when its last run in this
 * process is less than a day old.
 *
 * @param scratch the folder of the files of one request, from
 * `routes/scratch.ts`.
 */
export function createObjectCleanup(
  objects: ObjectStore,
  scratch: string,
  pending?: ArchiveDeleteQueue &
    Pick<CoordinationHandle, 'queueExpiredArchiveIntakes'>,
  reportFailure?: () => void,
): (now?: Date) => Promise<ObjectCleanupRun | null> {
  let lastRun: number | null = null;
  const sweep =
    pending &&
    createArchiveIntakeSweep(
      objects,
      (intakes, now, inactiveBefore) =>
        pending.queueExpiredArchiveIntakes(intakes, now, inactiveBefore),
      reportFailure,
    );
  return async (now = new Date()) => {
    if (pending) {
      await sweep?.(now).catch(() => reportFailure?.());
      await drainArchiveDeletes(objects, pending, {
        now,
        budgetMs: archiveDeleteBudgetMs,
        reportFailure,
      });
    }
    if (lastRun !== null && now.getTime() - lastRun < objectCleanupIntervalMs)
      return null;
    const removed = await removeStaleObjects(objects, now, sweep !== undefined);
    const files = await removeStaleFiles(
      scratch,
      new Date(now.getTime() - stagingLifetimeMs),
    );
    lastRun = now.getTime();
    return { ...removed, files };
  };
}
