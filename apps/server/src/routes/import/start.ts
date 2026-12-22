import { randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { type Actor, authorize, maxArchiveBytes } from '@tidynotebook/core';
import { deleteArchiveObject, importKey } from '@tidynotebook/storage-server';
import { ForbiddenError, ImportStateError } from '../../plugins/problem.ts';
import type { HandlerResult } from '../../plugins/register.ts';
import {
  type ArchiveJobLease,
  withArchiveJobRetryAfter,
} from '../archive-jobs.ts';
import {
  archiveTooLarge,
  cleanupFailed,
  importStorageFailure,
} from './failures.ts';
import {
  changeImportUpload,
  type ImportService,
  readCount,
  writer,
} from './intake.ts';
import {
  removeImportObjects,
  removeRetiredIntake,
  retireAccountImports,
} from './remove.ts';
import { checkImportStartRoom } from './room.ts';

type ImportStart = {
  readonly actor: Actor;
  readonly workspaceId: string;
  readonly importId: string;
  readonly size: number;
};

/** Opens the upload of a new import in place of the earlier ones. */
async function openImport(
  service: ImportService,
  request: FastifyRequest,
  { actor, workspaceId, importId, size }: ImportStart,
  lease: ArchiveJobLease,
): Promise<void> {
  const { store, attachments, jobs, multipartDelayMs } = service;
  const { objects } = attachments;
  const key = importKey(workspaceId, actor.accountId, importId);
  const entry = { key, action: 'session' } as const;
  // A committed retirement keeps a successor from reopening a ZIP
  // while an earlier delete is still in flight.
  const retired = await retireAccountImports(
    store,
    objects,
    jobs,
    actor,
    lease,
  );
  let queued = false;
  let starting = false;
  try {
    await store.transact(
      actor,
      workspaceId,
      (tx) => tx.archiveImports().queueUploadDelete(importId, lease.id),
      { archiveFence: lease },
    );
    queued = true;
    for (const { key: prior, attemptPrefix } of retired) {
      lease.assertHeld();
      await removeRetiredIntake(
        objects,
        jobs,
        prior,
        lease.signal,
        multipartDelayMs,
      );
      await removeImportObjects(
        objects,
        jobs,
        attemptPrefix,
        lease.signal,
        lease.assertHeld,
      );
    }
    await checkImportStartRoom(
      attachments,
      size,
      jobs,
      multipartDelayMs,
      () => {
        cleanupFailed(request, 'storage_cleanup');
      },
    );
    let sessionId: string | null = null;
    await lease.withFence(async (assertHeld) => {
      assertHeld();
      starting = true;
      await objects.startUpload(key, size);
      sessionId = await objects.uploadSession(key, lease.signal);
    });
    lease.assertHeld();
    // Workspace deletion and this confirmation use the same write lock.
    // A delete that wins leaves the queued cleanup due.
    const confirmed = await store.transact(
      actor,
      workspaceId,
      async (tx) => {
        const role = await tx.role(actor.accountId);
        if (!role || !authorize(actor, workspaceId, role, 'write').ok)
          throw new ForbiddenError();
        return tx.archiveImports().confirmUpload(importId, lease.id, sessionId);
      },
      { archiveFence: lease },
    );
    if (!confirmed) lease.lost();
  } catch (error) {
    if (starting) {
      await jobs
        .withArchiveDeleteClaim(
          key,
          AbortSignal.timeout(2_000),
          async (claim) => {
            await deleteArchiveObject(objects, entry, claim.signal);
            return true;
          },
        )
        .catch(() => {
          cleanupFailed(request, 'remove_unconfirmed_upload');
        });
    } else if (queued)
      await jobs.finishArchiveDelete(entry).catch(() => undefined);
    if (retired.length > 0)
      throw new ImportStateError(
        importStorageFailure(error),
        'import_replaced',
      );
    throw error;
  }
}

export async function startImport(
  service: ImportService,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<HandlerResult> {
  const { jobs, limits } = service;
  const { actor, workspaceId } = writer(request);
  const size = readCount(request.body, 'size');
  if (size > maxArchiveBytes) throw archiveTooLarge();
  const importId = randomUUID();
  const start = { actor, workspaceId, importId, size };
  await withArchiveJobRetryAfter(reply, () =>
    jobs.serializeImportStart(actor.accountId, () =>
      changeImportUpload(jobs, request, reply, actor.accountId, (lease) =>
        openImport(service, request, start, lease),
      ),
    ),
  );
  return {
    status: 201,
    mediaType: 'application/json',
    body: { importId, partBytes: limits.importPartBytes },
  };
}
