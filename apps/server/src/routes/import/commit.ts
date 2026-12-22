import { createHash, randomUUID } from 'node:crypto';
import { addAbortSignal, Readable } from 'node:stream';
import {
  type ArchiveImportProgress,
  type ArchiveImportResult,
  type ChangesetInput,
  commitChangeset,
  createAttachmentChangeset,
  createFileChangeset,
  OperationalError,
  readMutationReceipt,
  type WorkspaceStore,
  workspaceText,
} from '@tidynotebook/core';
import {
  ArchiveCommitUnknownError,
  importAttachmentKey,
} from '@tidynotebook/storage-server';
import {
  classifyError,
  DomainProblemError,
  ImportIncompleteError,
  InvalidContentError,
} from '../../plugins/problem.ts';
import { type ArchiveLinks, importedNoteText } from '../import-layout.ts';
import {
  type ArchiveSource,
  ArchiveSourceReadError,
  readArchiveEntry,
} from '../unzip.ts';
import {
  changedArchive,
  importStorageFailure,
  withImportStorage,
} from './failures.ts';
import {
  type CheckedEntry,
  type CheckedImage,
  type ImportContext,
  type ImportPlan,
  noteBatches,
} from './plan.ts';

/** Commits one checked image of the archive. */
async function importAttachment(
  source: ArchiveSource,
  image: CheckedImage,
  context: ImportContext,
  checkpoint?: ImportCheckpoint,
): Promise<void> {
  const { actor, workspaceId, attachments, lease, store, importId } = context;
  const bytes = await readArchiveEntry(source, image.entry);
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== image.digest)
    throw new Error(
      'Tidy Notebook: an image of the import changed in its file.',
    );
  const objectId = randomUUID();
  const key = importAttachmentKey(
    workspaceId,
    actor.accountId,
    importId,
    lease.id,
    objectId,
  );
  const entry = { key, action: 'object' } as const;
  await store.transact(
    actor,
    workspaceId,
    (tx) =>
      tx.archiveImports().queueAttemptDelete(importId, lease.id, objectId),
    { archiveFence: lease },
  );
  let written = false;
  try {
    lease.assertHeld();
    await withImportStorage(() =>
      attachments.objects.write(
        key,
        addAbortSignal(lease.signal, Readable.from([bytes])),
        bytes.length,
      ),
    );
    written = true;
    await attachments.saveTemporaryAttachment(
      actor,
      workspaceId,
      {
        id: objectId,
        digest,
        size: BigInt(bytes.length),
        mediaType: image.mediaType,
        width: image.width,
        height: image.height,
      },
      lease,
    );
    const finalized = await withImportStorage(() =>
      attachments.finalizeAttachmentObject(
        actor,
        workspaceId,
        objectId,
        digest,
        {
          importId,
          fence: lease,
        },
      ),
    );
    if (!finalized.ok)
      throw new InvalidContentError('The imported image did not finalize.');
  } catch (error) {
    // An unconfirmed write can appear after immediate cleanup.
    await context.runDelete(entry, written);
    throw error;
  }
  await context.acknowledge(entry);
  const input = createAttachmentChangeset({
    workspaceId,
    fileId: randomUUID(),
    revisionId: randomUUID(),
    path: image.path,
    objectId,
    digest,
    expectedHead: null,
    message: 'Import attachment.',
    ids: {
      mutationId: randomUUID(),
      deviceId: 'workspace-import',
      clientTime: new Date().toISOString(),
    },
  });
  await commitImportChangeset(input, context, checkpoint);
}

type ImportCheckpoint = {
  readonly id: string;
  readonly previousFiles: number;
  readonly archiveDigest: string;
} & (
  | { readonly result: ArchiveImportResult }
  | { readonly progress: ArchiveImportProgress }
);

async function commitImportChangeset(
  input: ChangesetInput,
  context: ImportContext,
  checkpoint?: ImportCheckpoint,
): Promise<void> {
  const { store, actor, workspaceId, lease } = context;
  const digest = `workspace-import-${input.mutationId}`;
  const fencedStore: WorkspaceStore = {
    documents: store.documents,
    transact(actor, workspaceId, run, options) {
      if (options?.readOnly)
        throw new Error(
          'An archive write fence requires a writable transaction.',
        );
      return store.transact(
        actor,
        workspaceId,
        async (tx) => {
          const imports = tx.archiveImports();
          if (
            checkpoint &&
            checkpoint.previousFiles > 0 &&
            !(await imports.matchesProgress(
              checkpoint.id,
              checkpoint.previousFiles,
              checkpoint.archiveDigest,
            ))
          )
            throw changedArchive();
          const value = await run(tx);
          if (
            checkpoint &&
            value !== null &&
            typeof value === 'object' &&
            'ok' in value &&
            value.ok === true
          ) {
            if ('result' in checkpoint)
              await imports.saveResult(checkpoint.id, checkpoint.result);
            else
              await imports.recordProgress(
                checkpoint.id,
                checkpoint.previousFiles,
                checkpoint.progress,
              );
          }
          return value;
        },
        { ...options, archiveFence: lease },
      );
    },
  };
  try {
    const accepted = await commitChangeset(fencedStore, actor, input, digest);
    if (!accepted.ok) throw new DomainProblemError(accepted.error);
  } catch (error) {
    if (!(error instanceof ArchiveCommitUnknownError)) throw error;
    // Reading the receipt takes the workspace lock. It waits for the original
    // transaction to end even if another job owns the archive lease now.
    const receipt = await readMutationReceipt(
      store,
      actor,
      workspaceId,
      input.mutationId,
    ).catch(() => null);
    if (receipt?.ok && receipt.value === null)
      throw new OperationalError(
        'unavailable',
        'The import changeset was not saved.',
      );
    if (
      !receipt?.ok ||
      receipt.value?.digest !== digest ||
      !receipt.value.outcome
    )
      throw error;
  }
}

/** Commits one batch of notes as one changeset. */
async function importNoteBatch(
  source: ArchiveSource,
  notes: readonly CheckedEntry[],
  links: ArchiveLinks,
  context: ImportContext,
  checkpoint?: ImportCheckpoint,
): Promise<void> {
  const { workspaceId } = context;
  const revisions: ChangesetInput['revisions'][number][] = [];
  const expectedHeads: Record<string, null> = {};
  for (const note of notes) {
    const text = importedNoteText(
      (await readArchiveEntry(source, note.entry)).toString('utf8'),
      note.path,
      links,
    );
    const fileId = randomUUID();
    const built = createFileChangeset({
      workspaceId,
      fileId,
      revisionId: randomUUID(),
      path: note.path,
      // An import starts the document of the note on the server (record 0084).
      content: workspaceText(text, 1),
      message: 'Import note.',
      ids: {
        mutationId: randomUUID(),
        deviceId: 'workspace-import',
        clientTime: new Date().toISOString(),
      },
    });
    expectedHeads[fileId] = null;
    revisions.push(...built.revisions);
  }
  const input: ChangesetInput = {
    workspaceId,
    mutationId: randomUUID(),
    deviceId: 'workspace-import',
    expectedHeads,
    revisions,
  };
  await commitImportChangeset(input, context, checkpoint);
}

/** Commits a checked archive with a checkpoint in each changeset. */
export async function commitArchive(
  source: ArchiveSource,
  plan: ImportPlan,
  context: ImportContext,
  intake: {
    readonly id: string;
    readonly digest: string;
    readonly legacy: boolean;
  },
): Promise<ArchiveImportResult> {
  const { result } = plan;
  const total = result.notes + result.attachments;
  const { store, lease, actor, workspaceId } = context;
  if (total === 0) {
    try {
      await store.transact(
        actor,
        workspaceId,
        (tx) => tx.archiveImports().saveResult(intake.id, result),
        { archiveFence: lease },
      );
    } catch (error) {
      if (!(error instanceof ArchiveCommitUnknownError)) throw error;
      const saved = await store
        .transact(actor, workspaceId, (tx) =>
          tx.archiveImports().result(intake.id),
        )
        .catch(() => null);
      if (saved === null) throw error;
      return saved;
    }
    return result;
  }
  let done = plan.committed;
  function checkpoint(batchSize: number): ImportCheckpoint {
    const { id, digest } = intake;
    const files = done + batchSize;
    const base = { id, previousFiles: done, archiveDigest: digest };
    if (files < total) return { ...base, progress: { files, total, digest } };
    return { ...base, result };
  }
  try {
    for (const batch of noteBatches(plan.notes)) {
      lease.assertHeld();
      await importNoteBatch(
        source,
        batch,
        plan.links,
        context,
        checkpoint(batch.length),
      );
      done += batch.length;
    }
    for (const image of plan.images) {
      lease.assertHeld();
      await importAttachment(source, image, context, checkpoint(1));
      done += 1;
    }
  } catch (error) {
    if (error instanceof ArchiveCommitUnknownError) throw error;
    const refusal = classifyError(
      importStorageFailure(
        error instanceof ArchiveSourceReadError ? error.cause : error,
      ),
    );
    if (
      done > 0 &&
      (refusal.code === 'storage_unavailable' ||
        refusal.code === 'internal_error' ||
        (intake.legacy && refusal.status < 500))
    )
      throw new ImportIncompleteError(
        `${String(done)} of ${String(total)} files were saved. ${refusal.detail} Retry this import to continue from the saved files.`,
        refusal.code === 'storage_unavailable'
          ? refusal.code
          : 'import_incomplete',
      );
    throw error;
  }
  return result;
}
