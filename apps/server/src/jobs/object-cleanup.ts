/**
 * The cleanup of the object store (record 0192).
 *
 * The hourly run of `composition/maintenance.ts` scans a page of archive
 * intakes and drains the archive outbox. Once a day it removes other staged objects and scratch
 * files older than one day, including files left by interrupted requests.
 */
import { addAbortListener } from 'node:events';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  archiveImportPrefix,
  defaultS3Timeouts,
  importIntakeFromKey,
  importKey,
  removeStaleObjects,
  deleteArchiveObject,
  stagingLifetimeMs,
  type ArchiveCleanupDeadline,
  type ArchiveMultipartQueue,
  type CoordinationHandle,
  type ArchiveIntakeCandidate,
  type ObjectStore,
  type MultipartSession,
  type StaleObjectsRemoved,
} from '@tidynotebook/storage-server';

/** How often one process lists the store. */
export const objectCleanupIntervalMs = 24 * 60 * 60 * 1000;
const archiveDeleteBudgetMs = 60_000;
const archiveMultipartRecoveryBudgetMs = 20_000;
const archiveMultipartScanBudgetMs = 5_000;
const archiveScanBudgetMs = 2_000;
const archiveActivityWaitMs = 10_000;
const archiveActivityReadMs = 30_000;
const archiveActivityConcurrency = 4;
const archiveScanEntries = 100;
// Older replicas publish activity when a part finishes. Leave an hour for an
// in-flight part before treating storage that has reached its expiry as idle.
const archiveInactivityMs = stagingLifetimeMs + 60 * 60 * 1000;

/** Leave time for Node to detect an expired request and for S3 to settle its writes. */
export function multipartAbortDelay(requestTimeoutMs: number): number {
  const { connectionMs, idleMs } = defaultS3Timeouts;
  return requestTimeoutMs + 30_000 + 3 * (connectionMs + idleMs);
}

export type ArchiveDeleteQueue = Pick<
  CoordinationHandle,
  | 'dueArchiveDeletes'
  | 'withArchiveDeleteClaim'
  | 'finishArchiveDelete'
  | 'retryArchiveDelete'
> &
  Partial<
    Pick<
      CoordinationHandle,
      | 'claimArchiveRetirementDelete'
      | 'preserveArchiveIntake'
      | 'archiveMultipart'
      | 'readArchiveDeleteSession'
    >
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
    readonly deadline?: number;
    readonly signal?: AbortSignal;
    readonly shutdown?: AbortSignal;
    readonly workspaceId?: string;
    readonly maxEntries?: number;
    readonly reportFailure?: (() => void) | undefined;
    readonly multipartDelayMs?: number;
  },
): Promise<void> {
  const {
    now,
    budgetMs,
    maxEntries = Infinity,
    reportFailure,
    shutdown,
  } = options;
  const signal = options.signal ?? AbortSignal.timeout(budgetMs);
  const deletionSignal = shutdown
    ? AbortSignal.any([signal, shutdown])
    : signal;
  const deadline = options.deadline ?? performance.now() + budgetMs;
  const databaseDeadline = { signal: deletionSignal, expiresAt: deadline };
  const skipped = new Set<string>();
  let remaining = maxEntries;
  const withinBudget = () =>
    !deletionSignal.aborted && performance.now() < deadline;
  const canRun = () => remaining > 0 && withinBudget();
  while (canRun()) {
    const due = (
      await pending.dueArchiveDeletes(
        now,
        options.workspaceId,
        databaseDeadline,
      )
    ).filter((entry) => !skipped.has(entry.key));
    if (due.length === 0) return;
    for (const entry of due) {
      if (!canRun()) return;
      remaining -= 1;
      const ran = await beforeAbort(
        deletionSignal,
        pending.withArchiveDeleteClaim(
          entry.key,
          deletionSignal,
          async (claim) => {
            const claimedDeadline = {
              signal: claim.signal,
              expiresAt: deadline,
              claim,
            };
            const canDelete = () => !claim.signal.aborted && withinBudget();
            try {
              if (
                entry.retirementObservedAt !== undefined &&
                !entry.retirementDeleteStarted
              ) {
                const check = AbortSignal.any([
                  claim.signal,
                  AbortSignal.timeout(archiveActivityReadMs),
                ]);
                const latestPart = await beforeAbort(
                  check,
                  objects.lastUploadPartActivity(entry.key, check),
                );
                if (!canDelete()) return false;
                if (latestPart === undefined)
                  throw new Error(
                    'The archive part activity check did not finish.',
                  );
                if (
                  latestPart !== null &&
                  latestPart > entry.retirementObservedAt
                ) {
                  if (
                    await pending.preserveArchiveIntake?.(
                      entry,
                      latestPart,
                      claimedDeadline,
                    )
                  )
                    return true;
                  throw new Error(
                    'The archive intake received another part before cleanup.',
                  );
                }
              }
              if (
                entry.retirementObservedAt !== undefined &&
                !(await pending.claimArchiveRetirementDelete?.(
                  entry,
                  now,
                  claimedDeadline,
                ))
              )
                return false;
              if (!canDelete()) return false;
              claim.assertHeld();
              if (
                entry.action === 'session' &&
                pending.archiveMultipart &&
                objects.listArchiveMultipartPage &&
                options.multipartDelayMs !== undefined
              ) {
                if (
                  !(await confirmArchiveAbort(
                    objects,
                    pending.archiveMultipart,
                    entry.key,
                    entry.sessionId ?? null,
                    options.multipartDelayMs,
                    claimedDeadline,
                  ))
                )
                  return false;
              } else {
                await deleteArchiveObject(objects, entry, claim.signal);
              }
              if (!canDelete()) return false;
              await pending.finishArchiveDelete(entry, claimedDeadline);
            } catch {
              if (!canDelete()) return false;
              reportFailure?.();
              await pending.retryArchiveDelete(entry, now, claimedDeadline);
            }
            return true;
          },
        ),
      );
      if (!withinBudget()) return;
      if (!ran) skipped.add(entry.key);
    }
  }
}

async function finishMultipartAbort(
  objects: ObjectStore,
  pending: ArchiveMultipartQueue,
  session: MultipartSession,
  deadline: ArchiveCleanupDeadline,
): Promise<void> {
  const { key, sessionId } = session;
  const { signal } = deadline;
  signal.throwIfAborted();
  await pending.recordAttempt(session, deadline);
  signal.throwIfAborted();
  await objects.abortUploadSession(key, sessionId, signal);
  signal.throwIfAborted();
  if ((await objects.uploadSession(key, signal)) === sessionId) {
    signal.throwIfAborted();
    await objects.removeUploadMarker(key, signal);
  }
  await pending.finish(session, deadline);
}

export async function confirmArchiveAbort(
  objects: ObjectStore,
  pending: ArchiveMultipartQueue,
  key: string,
  knownSession: string | null,
  delayMs: number,
  deadline: ArchiveCleanupDeadline,
): Promise<boolean> {
  const { signal } = deadline;
  const saved = await pending.read(key, deadline);
  const marker = await objects.uploadSession(key, signal);
  const sessions = new Set([knownSession, marker]);
  let waiting = false;
  // Older replicas can clear both the marker and the original queue entry.
  if (!knownSession && !marker) {
    const page = await objects.listArchiveMultipartPage?.(null, signal, key);
    for (const session of page?.sessions ?? []) sessions.add(session.sessionId);
    waiting = Boolean(page?.next);
  }
  for (const sessionId of sessions) {
    if (
      sessionId === null ||
      saved.some((entry) => entry.sessionId === sessionId)
    )
      continue;
    await pending.defer({ key, sessionId }, delayMs, deadline);
    waiting = true;
  }
  for (const session of saved) {
    if (session.ready)
      await finishMultipartAbort(objects, pending, session, deadline);
    else waiting = true;
  }
  return !waiting && saved.length < 32;
}

export async function recoverArchiveMultiparts(
  objects: ObjectStore,
  pending: ArchiveDeleteQueue,
  delayMs: number,
  deadline: ArchiveCleanupDeadline,
  workspaceId?: string,
  reportFailure?: () => void,
): Promise<void> {
  const queue = pending.archiveMultipart;
  if (!queue) return;
  const { signal } = deadline;
  const scanSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(archiveMultipartScanBudgetMs),
  ]);
  const scanDeadline = {
    ...deadline,
    signal: scanSignal,
    expiresAt: Math.min(
      deadline.expiresAt,
      performance.now() + archiveMultipartScanBudgetMs,
    ),
  };
  try {
    const scan = await queue.nextScan(workspaceId, scanDeadline);
    if (scan) {
      const cursor =
        scan.keyMarker === null
          ? null
          : {
              keyMarker: scan.keyMarker,
              uploadIdMarker: scan.uploadIdMarker,
              ...(scan.clientOrder ? { clientOrder: true as const } : {}),
            };
      const page = await objects.listArchiveMultipartPage?.(cursor, scanSignal);
      await queue.savePage(
        scan,
        page?.sessions ?? [],
        page?.next ?? null,
        delayMs,
        scanDeadline,
      );
    }
  } catch (error) {
    if (!signal.aborted) {
      if (!reportFailure) throw error;
      reportFailure();
    }
  }
  if (objects.listArchiveMultipartPage) {
    if (signal.aborted) return;
    for (const session of await queue.due(workspaceId, deadline)) {
      if (signal.aborted) return;
      await beforeAbort(
        signal,
        pending.withArchiveDeleteClaim(session.key, signal, async (claim) => {
          const claimed = { ...deadline, signal: claim.signal, claim };
          // The request that scheduled the session can also be the one to finish it.
          if (
            !(await queue.read(session.key, claimed)).some(
              (entry) => entry.sessionId === session.sessionId && entry.ready,
            )
          )
            return false;
          try {
            const recorded = await pending.readArchiveDeleteSession?.(claimed);
            await finishMultipartAbort(objects, queue, session, claimed);
            if (recorded === session.sessionId)
              await pending.finishArchiveDelete(
                { key: session.key, action: 'session' },
                claimed,
              );
          } catch {
            if (!signal.aborted) reportFailure?.();
          }
          return true;
        }),
      );
    }
  }
}

async function* listArchiveIntakes(
  objects: ObjectStore,
  shutdown: AbortSignal,
): AsyncGenerator<ArchiveIntakeCandidate | null> {
  for await (const upload of objects.listUploads(
    archiveImportPrefix,
    shutdown,
  )) {
    const intake = importIntakeFromKey(upload.key);
    yield intake && { ...intake, observedAt: upload.startedAt };
  }
  for await (const item of objects.list(archiveImportPrefix, shutdown)) {
    const intake = importIntakeFromKey(item.key);
    yield intake && { ...intake, observedAt: item.modifiedAt };
  }
}

function createArchiveIntakeSweep(
  objects: ObjectStore,
  queueIntakes: CoordinationHandle['queueExpiredArchiveIntakes'],
  shutdown: AbortSignal,
  reportFailure?: () => void,
) {
  // Each record takes the archive job lock and then tries the workspace lock.
  // PostgreSQL releases the locks of one transaction one at a time, so a record
  // that waits on the job lock can wake while the workspace lock of the record
  // before it is still held, and skip its intake. One record at a time keeps
  // the records of a sweep from skipping each other.
  let recording: Promise<unknown> = Promise.resolve();
  const queue: typeof queueIntakes = (...args) => {
    const recorded = recording.then(() => queueIntakes(...args));
    recording = recorded.catch(() => undefined);
    return recorded;
  };
  let scan = listArchiveIntakes(objects, shutdown);
  let reading: ReturnType<typeof scan.next> | undefined;
  const checking = new Map<
    string,
    { readonly write: Promise<void>; readonly settled: Promise<void> }
  >();

  function checkActivity(
    key: string,
    intake: ArchiveIntakeCandidate,
    now: Date,
    inactiveBefore: Date,
  ): void {
    const signal = AbortSignal.any([
      shutdown,
      AbortSignal.timeout(archiveActivityReadMs),
    ]);
    const read = Promise.resolve().then(() => {
      signal.throwIfAborted();
      return objects.lastUploadActivity(key, signal);
    });
    let fallback: Promise<Date | null> | undefined;
    const record = (activity: Date | null | undefined, verified = false) => {
      const candidate: ArchiveIntakeCandidate =
        activity === undefined
          ? { ...intake, activityReadFailed: true }
          : {
              ...intake,
              observedAt:
                activity !== null && activity > intake.observedAt
                  ? activity
                  : intake.observedAt,
              ...(verified ? { activityVerified: true } : {}),
            };
      return queue([candidate], now, inactiveBefore);
    };
    const write = beforeAbort(signal, read)
      .catch(() => undefined)
      .then(async (activity) => {
        if (shutdown.aborted) return;
        const checkParts = await record(activity);
        if (!checkParts.includes(key)) return;
        // Do not start a fallback while a timed-out adapter read still owns the slot.
        await beforeAbort(shutdown, Promise.allSettled([read]));
        if (shutdown.aborted) return;
        const fallbackSignal = AbortSignal.any([
          shutdown,
          AbortSignal.timeout(archiveActivityReadMs),
        ]);
        fallback = Promise.resolve().then(() => {
          fallbackSignal.throwIfAborted();
          return objects.lastUploadPartActivity(key, fallbackSignal);
        });
        const newestPart = await beforeAbort(fallbackSignal, fallback).catch(
          () => undefined,
        );
        if (!shutdown.aborted && newestPart !== undefined)
          await record(newestPart, true);
      })
      .catch(() => reportFailure?.());
    // An adapter that has not yet returned still owns its slot after timeout.
    const settled = Promise.allSettled([read, write]).then(async () => {
      await fallback?.catch(() => undefined);
      checking.delete(key);
    });
    checking.set(key, { write, settled });
  }

  async function run(now: Date): Promise<void> {
    const signal = AbortSignal.any([
      shutdown,
      AbortSignal.timeout(archiveScanBudgetMs),
    ]);
    const inactiveBefore = new Date(now.getTime() - archiveInactivityMs);
    const batch: ArchiveIntakeCandidate[] = [];
    try {
      for (
        let index = 0;
        index < archiveScanEntries && !signal.aborted;
        index += 1
      ) {
        if (checking.size >= archiveActivityConcurrency) {
          await beforeAbort(
            signal,
            Promise.race([...checking.values()].map((check) => check.settled)),
          );
          if (signal.aborted) break;
        }
        const next = await beforeAbort(signal, (reading ??= scan.next()));
        if (next === undefined || shutdown.aborted) break;
        reading = undefined;
        if (next.done) {
          scan = listArchiveIntakes(objects, shutdown);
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
        if (checking.has(key)) continue;
        checkActivity(key, intake, now, inactiveBefore);
      }
    } catch (error) {
      reading = undefined;
      scan = listArchiveIntakes(objects, shutdown);
      if (!shutdown.aborted) await queue(batch, now, inactiveBefore);
      throw error;
    }
    if (shutdown.aborted) return;
    await queue(batch, now, inactiveBefore);
    if (checking.size > 0)
      await beforeAbort(
        AbortSignal.any([shutdown, AbortSignal.timeout(archiveActivityWaitMs)]),
        Promise.all([...checking.values()].map((check) => check.write)),
      );
  }

  return {
    run,
    close: () =>
      Promise.allSettled([...checking.values()].map((check) => check.write)),
  };
}

/** What one run removed. */
export type ObjectCleanupRun = StaleObjectsRemoved & {
  /** The files of the scratch folder that it removed. */
  readonly files: number;
};

type ObjectCleanup = ((now?: Date) => Promise<ObjectCleanupRun | null>) & {
  close(): Promise<void>;
};

/** Removes each file of `folder` that was last written before `cutoff`. */
export async function removeStaleFiles(
  folder: string,
  cutoff: Date,
  signal?: AbortSignal,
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
    if (signal?.aborted) break;
    const path = join(folder, name);
    try {
      const found = await stat(path);
      if (signal?.aborted) break;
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
  multipartDelayMs = multipartAbortDelay(60_000),
): ObjectCleanup {
  let lastRun: number | null = null;
  let running: Promise<ObjectCleanupRun | null> | undefined;
  const controller = new AbortController();
  const { signal } = controller;
  const sweep =
    pending &&
    createArchiveIntakeSweep(
      objects,
      (intakes, now, inactiveBefore) =>
        pending.queueExpiredArchiveIntakes(intakes, now, inactiveBefore),
      signal,
      reportFailure,
    );
  async function run(now: Date): Promise<ObjectCleanupRun | null> {
    if (pending) {
      const options = {
        now,
        budgetMs: archiveDeleteBudgetMs,
        deadline: performance.now() + archiveDeleteBudgetMs,
        signal: AbortSignal.timeout(archiveDeleteBudgetMs),
        shutdown: signal,
        reportFailure,
        multipartDelayMs,
      };
      const drain = () =>
        drainArchiveDeletes(objects, pending, options).catch(
          (error: unknown) => {
            if (!signal.aborted && !options.signal.aborted) throw error;
          },
        );
      // A new activity scan could otherwise occupy a reader needed by a due delete.
      await drain();
      if (signal.aborted) return null;
      await recoverArchiveMultiparts(
        objects,
        pending,
        multipartDelayMs,
        {
          signal: AbortSignal.any([
            signal,
            AbortSignal.timeout(archiveMultipartRecoveryBudgetMs),
          ]),
          expiresAt: performance.now() + archiveMultipartRecoveryBudgetMs,
        },
        undefined,
        reportFailure,
      ).catch(() => {
        if (!signal.aborted) reportFailure?.();
      });
      if (signal.aborted) return null;
      await sweep?.run(now).catch(() => reportFailure?.());
      if (signal.aborted) return null;
      await drain();
    }
    if (signal.aborted) return null;
    if (lastRun !== null && now.getTime() - lastRun < objectCleanupIntervalMs)
      return null;
    const removed = await beforeAbort(
      signal,
      removeStaleObjects(objects, now, sweep !== undefined, signal),
    ).catch((error: unknown) => {
      if (!signal.aborted) throw error;
    });
    if (removed === undefined || signal.aborted) return null;
    const files = await beforeAbort(
      signal,
      removeStaleFiles(
        scratch,
        new Date(now.getTime() - stagingLifetimeMs),
        signal,
      ),
    );
    if (files === undefined || signal.aborted) return null;
    lastRun = now.getTime();
    return { ...removed, files };
  }

  return Object.assign(
    (now = new Date()) =>
      signal.aborted
        ? Promise.resolve(null)
        : (running ??= run(now).finally(() => {
            running = undefined;
          })),
    {
      async close() {
        controller.abort();
        await Promise.allSettled([running, sweep?.close()]);
      },
    },
  );
}
