import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Actor, WorkspaceStore } from '@tidynotebook/core';
import type { AttachmentStore } from '@tidynotebook/storage-server';
import { requireActor } from '../../auth/actor.ts';
import type { AttemptCounter } from '../../plugins/attempt-store.ts';
import { ForbiddenError } from '../../plugins/problem.ts';
import {
  type ArchiveJobLease,
  type ArchiveJobs,
  reserveArchiveJob,
} from '../archive-jobs.ts';
import { readText } from '../files.ts';
import { cleanupFailed, withImportStorage } from './failures.ts';

/** A whole number of a validated request part. */
export function readCount(value: unknown, key: string): number {
  const member: unknown =
    value !== null && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value))[key]
      : undefined;
  if (typeof member !== 'number' || !Number.isSafeInteger(member))
    throw new Error(`Tidy Notebook: the validated request has no ${key}.`);
  return member;
}

/** The actor of a request that may write to the workspace of its path. */
export function writer(request: FastifyRequest): {
  readonly actor: Actor;
  readonly workspaceId: string;
} {
  const actor = requireActor(request).actor;
  const workspaceId = readText(request.params, 'workspaceId');
  const grant = actor.grants.find((entry) => entry.workspaceId === workspaceId);
  if (grant === undefined || !grant.actions.includes('write'))
    throw new ForbiddenError();
  return { actor, workspaceId };
}

/** What the handlers of the import share. */
export type ImportService = {
  readonly store: WorkspaceStore;
  readonly attachments: AttachmentStore;
  readonly jobs: ArchiveJobs;
  readonly limits: {
    readonly attachmentBytes: number;
    readonly importPartBytes: number;
    readonly uploadIdleTimeoutMs: number;
    readonly requestTimeoutMs: number;
  };
  /** The folder of the files of one request, from `scratch.ts`. */
  readonly scratch: string;
  readonly archiveIntakeV2: () => boolean;
  /** Counts the parts, the completions and the aborts of an account. */
  readonly attempts: AttemptCounter;
  readonly multipartDelayMs: number;
};

export function closeImportIntake(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  importId: string,
  lease: ArchiveJobLease,
  preserveProgress: boolean,
): Promise<boolean> {
  return store.transact(
    actor,
    workspaceId,
    async (tx) => {
      const archive = tx.archiveImports();
      if (preserveProgress) {
        if (await archive.closeUnstarted(importId)) return true;
        const { upload, result } = await archive.status(importId);
        if (upload || result) return false;
      }
      // A v0.35.9 upload can exist in the object store without an upload row.
      await archive.retire(importId, null);
      return true;
    },
    { archiveFence: lease },
  );
}

/** Runs a change of the open upload of an account under its archive job. */
export async function changeImportUpload(
  jobs: ArchiveJobs,
  request: FastifyRequest,
  reply: FastifyReply,
  accountId: string,
  run: (lease: ArchiveJobLease) => Promise<void>,
): Promise<void> {
  const lease = await reserveArchiveJob(jobs, reply, accountId, 0);
  try {
    await withImportStorage(() => run(lease));
  } finally {
    await lease.release().catch(() => {
      cleanupFailed(request, 'release_reservation');
    });
  }
}
