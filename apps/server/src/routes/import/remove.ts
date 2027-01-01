import type { FastifyRequest } from 'fastify';
import {
  type Actor,
  OperationalError,
  type WorkspaceStore,
} from '@tidynotebook/core';
import {
  accountImportPrefix,
  type ArchiveDeleteClaim,
  deleteArchiveObject,
  givenNames,
  importAttemptPrefix,
  importIntakeFromKey,
  type ObjectStore,
} from '@tidynotebook/storage-server';
import { confirmArchiveAbort } from '../../jobs/object-cleanup.ts';
import { classifyError } from '../../plugins/problem.ts';
import type { ArchiveJobLease, ArchiveJobs } from '../archive-jobs.ts';
import { cleanupFailed } from './failures.ts';
import type { ImportService } from './intake.ts';
import type { ImportContext } from './plan.ts';

export async function retireAccountImports(
  store: WorkspaceStore,
  objects: ObjectStore,
  jobs: ArchiveJobs,
  actor: Actor,
  lease: ArchiveJobLease,
): Promise<readonly { key: string; attemptPrefix: string }[]> {
  const { accountId } = actor;
  const prefix = accountImportPrefix(accountId);
  const keys = new Set<string>();
  lease.assertHeld();
  for await (const upload of objects.listUploads(prefix)) {
    lease.assertHeld();
    keys.add(upload.key);
  }
  for await (const item of objects.list(prefix)) {
    lease.assertHeld();
    keys.add(item.key);
  }
  const retired: { key: string; attemptPrefix: string }[] = [];
  for (const key of keys) {
    const intake = importIntakeFromKey(key);
    if (intake === null || intake.accountId !== accountId) continue;
    const { workspaceId, importId } = intake;
    lease.assertHeld();
    const sessionId = await objects.uploadSession(key, lease.signal);
    let closed = false;
    if (
      actor.grants.some(
        (grant) =>
          grant.workspaceId === workspaceId && grant.actions.includes('write'),
      )
    ) {
      try {
        await store.transact(
          actor,
          workspaceId,
          (tx) => tx.archiveImports().retire(importId, sessionId),
          { archiveFence: lease },
        );
        closed = true;
      } catch (error) {
        const { status } = classifyError(error);
        if (status !== 403 && status !== 404 && status !== 423) throw error;
      }
    }
    if (
      !closed &&
      !(await jobs.queueOrphanedArchiveIntake(
        accountId,
        workspaceId,
        importId,
        lease.id,
        sessionId,
      ))
    )
      continue;
    retired.push({
      key,
      attemptPrefix: importAttemptPrefix(workspaceId, accountId, importId),
    });
  }
  return retired;
}

export async function removeImportObjects(
  objects: ObjectStore,
  jobs: ArchiveJobs,
  prefix: string,
  signal: AbortSignal,
  assertHeld: () => void,
): Promise<void> {
  assertHeld();
  const joined: string[] = [];
  const list = givenNames(objects.list(prefix, signal));
  for await (const item of list.items) {
    assertHeld();
    joined.push(item.key);
  }
  for (const key of joined) {
    assertHeld();
    await jobs.withArchiveDeleteClaim(key, signal, async (claim) => {
      await objects.remove(key, claim.signal);
      return true;
    });
  }
  const cut = list.cut();
  if (cut !== null) throw cut;
}

export function archiveDeleteDeadline(claim: ArchiveDeleteClaim) {
  const budgetMs = 2_000;
  return {
    signal: AbortSignal.any([claim.signal, AbortSignal.timeout(budgetMs)]),
    expiresAt: performance.now() + budgetMs,
    claim,
  };
}

export async function removeRetiredIntake(
  objects: ObjectStore,
  jobs: ArchiveJobs,
  key: string,
  signal: AbortSignal,
  multipartDelayMs: number,
  mode: 'retire' | 'cancel' | 'completed' = 'retire',
): Promise<void> {
  const removed = await jobs.withArchiveDeleteClaim(
    key,
    signal,
    async (claim) => {
      const deadline = archiveDeleteDeadline(claim);
      const sessionId = await jobs.readArchiveDeleteSession(deadline);
      claim.assertHeld();
      if (mode === 'completed' && objects.kind === 's3') {
        // The join already confirmed that S3 completed the multipart session.
        await objects.removeUploadMarker(key, claim.signal);
      } else if (jobs.archiveMultipart && objects.listArchiveMultipartPage) {
        if (
          !(await confirmArchiveAbort(
            objects,
            jobs.archiveMultipart,
            key,
            sessionId,
            multipartDelayMs,
            deadline,
          ))
        )
          return false;
      } else if (sessionId !== null || mode !== 'cancel') {
        await objects.abortUploadSession(key, sessionId, claim.signal);
        claim.assertHeld();
        await objects.removeUploadMarker(key, claim.signal);
      } else {
        if (
          (await objects.declaredSize(key)) === null &&
          (await objects.size(key, claim.signal)) === null
        )
          return true;
        // A legacy session has only a marker. This operation reads it and
        // aborts the session before it removes the marker.
        claim.assertHeld();
        await objects.abortUpload(key, claim.signal);
      }
      claim.assertHeld();
      await objects.remove(key, claim.signal);
      for (const action of ['session', 'marker', 'object'] as const)
        await jobs.finishArchiveDelete(
          { key, action },
          archiveDeleteDeadline(claim),
        );
      return true;
    },
  );
  if (!removed && mode === 'cancel')
    throw new OperationalError(
      'unavailable',
      'The object store has not confirmed removal of the upload parts.',
    );
}

/** The deletes of one import, whose failures stay in the queue and the log. */
export function importDeletes(
  { attachments, jobs }: Pick<ImportService, 'attachments' | 'jobs'>,
  request: FastifyRequest,
): Pick<ImportContext, 'runDelete' | 'acknowledge'> {
  return {
    async runDelete(entry, confirm) {
      try {
        await jobs.withArchiveDeleteClaim(
          entry.key,
          AbortSignal.timeout(2_000),
          async (claim) => {
            await deleteArchiveObject(attachments.objects, entry, claim.signal);
            if (confirm)
              await jobs.finishArchiveDelete(
                entry,
                archiveDeleteDeadline(claim),
              );
            return true;
          },
        );
      } catch {
        cleanupFailed(request, 'remove_object');
      }
    },
    acknowledge: (entry) =>
      jobs.finishArchiveDelete(entry).catch(() => {
        cleanupFailed(request, 'confirm_object_removal');
      }),
  };
}
