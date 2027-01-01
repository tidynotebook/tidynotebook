import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  type ArchiveImportProgress,
  type ArchiveImportRepository,
  type ArchiveImportResult,
  type ArchiveImportUpload,
  maxArchiveBytes,
} from '@tidynotebook/core';
import {
  ArchiveCommitUnknownError,
  importAttemptKey,
  importKey,
} from '@tidynotebook/storage-server';
import { ArchiveJobLeaseLostError } from '../../plugins/busy.ts';
import {
  classifyError,
  ImportStateError,
  NotFoundError,
} from '../../plugins/problem.ts';
import type { HandlerResult } from '../../plugins/register.ts';
import { openArchiveFile, writeArchiveFile } from '../archive-file.ts';
import { reserveArchiveJob } from '../archive-jobs.ts';
import { readText } from '../files.ts';
import { ArchiveSourceReadError, fileSource } from '../unzip.ts';
import { archiveDigest, checkArchive, readDirectory } from './check.ts';
import { commitArchive } from './commit.ts';
import {
  changedArchive,
  cleanupFailed,
  importStorageFailure,
  noImport,
  partsRefused,
  withImportStorage,
} from './failures.ts';
import { closeImportIntake, type ImportService, writer } from './intake.ts';
import { joinImportUpload } from './join.ts';
import type { ImportContext } from './plan.ts';
import { importDeletes, removeRetiredIntake } from './remove.ts';
import { checkBodyRoom } from './room.ts';
import { accountEndSends, countImportSend } from './sends.ts';

/** One completion that holds its archive job, and how far it came. */
type Completion = {
  readonly service: ImportService;
  readonly request: FastifyRequest;
  readonly context: ImportContext;
  readonly key: string;
  readonly attemptKey: string;
  readonly size: number;
  readonly status: () => Promise<ImportStatus>;
  startedCopy: boolean;
  copySettled: boolean;
  committed: boolean;
  closedIntake: boolean;
};

type ImportStatus = Awaited<ReturnType<ArchiveImportRepository['status']>>;

function importAnswer(
  result: ArchiveImportResult,
  replayed?: true,
): HandlerResult {
  return {
    status: 200,
    mediaType: 'application/json',
    body: result,
    ...(replayed ? { replayed } : {}),
  };
}

/** Joins the parts, and copies the archive to the key of this attempt. */
async function publishAttempt(
  completion: Completion,
  upload: ArchiveImportUpload | null,
  useIntake: boolean,
): Promise<void> {
  const { service, context, key, attemptKey, size } = completion;
  const { store, attachments, scratch } = service;
  const { actor, workspaceId, importId, lease } = context;
  const { objects } = attachments;
  const inImport = <T>(
    run: (imports: ArchiveImportRepository) => Promise<T>,
  ): Promise<T> =>
    store.transact(actor, workspaceId, (tx) => run(tx.archiveImports()), {
      archiveFence: lease,
    });
  let sessionId: string | null = null;
  if (useIntake)
    sessionId =
      upload === null
        ? await withImportStorage(() =>
            objects.uploadSession(key, lease.signal),
          )
        : upload.sessionId;
  await checkBodyRoom(scratch, size, maxArchiveBytes, lease.otherDiskBytes);
  lease.assertHeld();
  await joinImportUpload(
    objects,
    key,
    size,
    lease,
    upload,
    useIntake
      ? (parts) =>
          inImport((imports) => imports.recordParts(importId, parts, sessionId))
      : undefined,
  );
  if (!useIntake) {
    // Keep the existing join format during rollout and track the joined
    // ZIP so a later request can resume after a committed changeset.
    await inImport((imports) => imports.recordParts(importId, null, null));
    return;
  }
  await inImport((imports) => imports.queueAttemptDelete(importId, lease.id));
  lease.assertHeld();
  completion.startedCopy = true;
  const copy = await withImportStorage(() =>
    objects.copy(key, attemptKey, lease.signal),
  );
  completion.copySettled = copy.settled;
  if (!copy.copied) throw noImport();
  const generation = await inImport((imports) =>
    imports.publish(importId, lease.id),
  );
  if (generation !== lease.id) lease.lost();
}

/** Reads the joined archive from a file of the server, checks it and commits it. */
async function commitJoinedArchive(
  { service, request, context, key, attemptKey, size }: Completion,
  progress: ArchiveImportProgress | null,
  useIntake: boolean,
): Promise<ArchiveImportResult> {
  const { attachments, limits, scratch } = service;
  const { importId, lease } = context;
  const { objects } = attachments;
  const sourceKey = useIntake ? attemptKey : key;
  const openLocalArchive = useIntake ? objects.openLocalArchive : undefined;
  const handle = openLocalArchive
    ? await withImportStorage(() => openLocalArchive(sourceKey, lease.signal))
    : await openArchiveFile(scratch, 'import');
  if (handle === null) throw noImport();
  try {
    const written = openLocalArchive
      ? (await withImportStorage(() => handle.stat())).size
      : await withImportStorage(async () => {
          const stream = await objects.read(sourceKey, lease.signal);
          if (stream === null) throw noImport();
          return writeArchiveFile(handle, stream, lease);
        });
    lease.assertHeld();
    if (written !== size) throw partsRefused();
    const source = fileSource(handle, size);
    const entries = await readDirectory(source);
    const digest = await archiveDigest(source, lease);
    if (progress && progress.digest !== digest) throw changedArchive();
    const plan = await checkArchive(
      source,
      entries,
      context,
      limits.attachmentBytes,
      progress,
    );
    lease.assertHeld();
    return await commitArchive(source, plan, context, {
      id: importId,
      digest,
      legacy: !useIntake,
    });
  } finally {
    await handle.close().catch(() => {
      cleanupFailed(request, 'close_scratch_file');
    });
  }
}

/**
 * Answers a completion that failed: the result that another request saved, or
 * the failure. A refusal of the archive closes an import that saved nothing.
 */
async function settleFailure(
  completion: Completion,
  error: unknown,
): Promise<HandlerResult> {
  const { service, context, status: importStatus } = completion;
  const { actor, workspaceId, importId, lease } = context;
  if (error instanceof NotFoundError) {
    const { result } = await importStatus();
    if (result) return importAnswer(result, true);
  }
  if (error instanceof ArchiveCommitUnknownError) throw error;
  const failure = importStorageFailure(
    error instanceof ArchiveSourceReadError ? error.cause : error,
  );
  const { status } = classifyError(failure);
  if (status >= 400 && status < 500 && ![408, 423, 429].includes(status)) {
    try {
      lease.assertHeld();
      completion.closedIntake = await closeImportIntake(
        service.store,
        actor,
        workspaceId,
        importId,
        lease,
        true,
      );
    } catch (error) {
      if (!(error instanceof ArchiveJobLeaseLostError)) throw error;
    }
    if (!completion.closedIntake)
      throw new ImportStateError(failure, 'import_retained');
  } else lease.assertHeld();
  throw failure;
}

/** Removes what a completion no longer needs, and releases its job. */
async function endCompletion(completion: Completion): Promise<void> {
  const { service, request, context, key, attemptKey } = completion;
  const { startedCopy, copySettled, committed, closedIntake } = completion;
  const { attachments, jobs, multipartDelayMs } = service;
  const { lease } = context;
  const removeAttempt = async () => {
    if (!startedCopy) return;
    const entry = { key: attemptKey, action: 'object' } as const;
    // An unconfirmed copy can appear after this delete succeeds.
    await context.runDelete(entry, copySettled);
  };
  const removeIntake = async () => {
    if (!committed && !closedIntake) return;
    await removeRetiredIntake(
      attachments.objects,
      jobs,
      key,
      AbortSignal.timeout(2_000),
      multipartDelayMs,
      committed ? 'completed' : 'retire',
    ).catch(() => {
      cleanupFailed(request, 'remove_closed_import');
    });
  };
  await Promise.allSettled([removeAttempt(), removeIntake()]);
  const released = lease.release().catch(() => {
    cleanupFailed(request, 'release_reservation');
  });
  // If PostgreSQL cannot answer, the reservation still expires on its own.
  if (!lease.signal.aborted) await released;
}

export async function completeImport(
  service: ImportService,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<HandlerResult> {
  const { store, attachments, jobs, scratch, archiveIntakeV2 } = service;
  const { actor, workspaceId } = writer(request);
  const importId = readText(request.params, 'importId');
  const importStatus = () =>
    store.transact(
      actor,
      workspaceId,
      (tx) => tx.archiveImports().status(importId),
      { readOnly: true },
    );
  async function savedOrNotFound(): Promise<HandlerResult> {
    const { result } = await importStatus();
    if (result) return importAnswer(result, true);
    throw noImport();
  }
  const initialStatus = await importStatus();
  if (initialStatus.result) return importAnswer(initialStatus.result, true);
  if (initialStatus.upload?.closed) return savedOrNotFound();
  await countImportSend(
    service.attempts,
    reply,
    `completions:${actor.accountId}`,
    accountEndSends,
  );
  const key = importKey(workspaceId, actor.accountId, importId);
  // An open upload states its parts. An upload that a refusal below
  // stopped after the join is one object of the store already.
  // The parts make the archive that the start declared, or nothing.
  const size = await withImportStorage(
    async () =>
      (await attachments.objects.declaredSize(key)) ??
      (await attachments.objects.size(key)),
  );
  if (size === null) return savedOrNotFound();
  const lease = await reserveArchiveJob(jobs, reply, actor.accountId, size);
  const completion: Completion = {
    service,
    request,
    context: {
      actor,
      workspaceId,
      store,
      attachments,
      scratch,
      lease,
      importId,
      ...importDeletes(service, request),
    },
    key,
    attemptKey: importAttemptKey(
      workspaceId,
      actor.accountId,
      importId,
      lease.id,
    ),
    size,
    status: importStatus,
    startedCopy: false,
    copySettled: false,
    committed: false,
    closedIntake: false,
  };
  try {
    const { result: saved, upload } = await importStatus();
    if (saved) return importAnswer(saved, true);
    if (upload?.closed) throw noImport();
    lease.assertHeld();
    const useIntake = archiveIntakeV2() || upload !== null;
    await publishAttempt(completion, upload, useIntake);
    lease.assertHeld();
    const result = await commitJoinedArchive(
      completion,
      upload?.progress ?? null,
      useIntake,
    );
    completion.committed = true;
    return importAnswer(result);
  } catch (error) {
    return await settleFailure(completion, error);
  } finally {
    await endCompletion(completion);
  }
}
