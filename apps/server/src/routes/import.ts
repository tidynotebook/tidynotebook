/**
 * Import of one portable workspace tree from a ZIP archive.
 *
 * An import takes every archive that an export writes (issue 243). Both read
 * `maxArchiveEntries` and `maxArchiveBytes` of `@tidynotebook/core`, which are the
 * bounds of the zip format, so an archive of the largest export is an archive
 * of the largest import.
 *
 * A proxy in front of the server refuses a large request body, so the archive
 * comes in parts (record 0192). The start opens an upload in the object store
 * of the installation, each part goes to that upload, and the completion
 * joins the parts. Any server instance takes each of these requests, because
 * the upload lives in the store and its key names the workspace, the account
 * and the import. The upload keeps the size that its start declared, and
 * each part and the completion keep to it, by `importPartSize` and
 * `importPartsProblem` of `@tidynotebook/core`, so the parts never hold more
 * than the start checked.
 *
 * Such an archive does not fit in memory, so the completion keeps it in a file
 * of the server while it reads it. The file is removed from its folder as soon
 * as it is open, so it leaves nothing behind when the import ends, fails, or
 * the process stops. Record 0170 bounds the rest:
 *
 * - An account has one open import: a start removes every earlier import of
 *   the account, and a client that fails removes its own with the abort.
 * - When the store is the disk of the server, a start and each part are
 *   refused with 507 before a byte is read when the free space, less
 *   `archiveDiskReserveBytes`, cannot hold them.
 * - One import of an account and a few of the installation run at once. The
 *   completion holds the job, and a part holds none.
 * - The completion reserves its job with the size of its parts, and an
 *   archive that the free space, less `archiveDiskReserveBytes` and less the
 *   archives of the other running imports, cannot hold is refused with 507
 *   before the parts are joined. The parts stay for a later completion.
 * - A part body that stops ends that part, and the store keeps none of it.
 * - Every entry is checked before the first commit: the paths in NFC, each
 *   free and each once, each note under the limits of the grammar, each
 *   image, and the room of the owner. Only a failure of the service stops the
 *   import after its first commit, and the answer states what came in.
 *
 * Then one entry at a time expands, and the notes go in batches that
 * `maxFilesPerChangeset` and `noteBatchBytes` bound, so the memory of an
 * import is one batch of notes or one image.
 *
 * An Obsidian vault imports as well (record 0172). `import-layout.ts` leaves
 * out the settings of a tool and every file that is neither a note nor a
 * picture, and the answer names them. It moves a picture beside a note into
 * `attachments/`, and turns each wiki link whose target is in the archive
 * into a standard link. The check parses each note, and counts its size, as
 * the commit writes it.
 */
import { manifestEntries, manifestPath } from './archive-manifest.ts';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, statfs, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { addAbortSignal, finished, PassThrough, Readable } from 'node:stream';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  attachmentMediaTypeOf,
  authorize,
  commitChangeset,
  createAttachmentChangeset,
  createFileChangeset,
  importPartSize,
  importPartsProblem,
  listFiles,
  maxArchiveBytes,
  maxFilesPerChangeset,
  maxImportParts,
  maxPageSize,
  workspaceText,
  normalizePath,
  OperationalError,
  readMutationReceipt,
  type Actor,
  type ArchiveImportPart,
  type ArchiveImportProgress,
  type ArchiveImportUpload,
  type ArchiveImportResult,
  type AttachmentMediaType,
  type ChangesetInput,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { markdownLimits, parseMarkdown } from '@tidynotebook/markdown';
import {
  accountImportPrefix,
  ArchiveCommitUnknownError,
  BodyLengthError,
  deleteArchiveObject,
  importAttachmentKey,
  importIntakeFromKey,
  importKey,
  importAttemptKey,
  importAttemptPrefix,
  isTemporaryObjectError,
  markdownLimitCode,
  writeChargeBytes,
  type ArchiveDeleteClaim,
  type AttachmentStore,
  type ArchiveDelete,
  type ObjectStore,
  WorkspaceUnavailableError,
} from '@tidynotebook/storage-server';
import { requireActor } from '../auth/actor.ts';
import { inspectImage } from '../jobs/inspect-image.ts';
import {
  confirmArchiveAbort,
  drainArchiveDeletes,
  multipartAbortDelay,
} from '../jobs/object-cleanup.ts';
import { watchBodyIdle } from '../plugins/body-idle-timeout.ts';
import {
  ArchiveJobLeaseLostError,
  ArchiveRefusedError,
  classifyError,
  DomainProblemError,
  ForbiddenError,
  ImportIncompleteError,
  ImportNoteRefusedError,
  ImportStateError,
  InvalidContentError,
  NotFoundError,
  PayloadTooLargeError,
  RequestContractError,
  RequestTimeoutError,
  StorageFullError,
} from '../plugins/problem.ts';
import type { HandlerMap, HandlerResult } from '../plugins/register.ts';
import { mebibyte } from '../config.ts';
import { openArchiveFile, writeArchiveFile } from './archive-file.ts';
import {
  reserveArchiveJob,
  withArchiveJobRetryAfter,
  type ArchiveJobLease,
  type ArchiveJobs,
} from './archive-jobs.ts';
import {
  archiveLinks,
  entryRole,
  importedNoteText,
  placedPictures,
  skippedFiles,
  utf8Bytes,
  type ArchiveLinks,
} from './import-layout.ts';
import { readText } from './files.ts';
import {
  fileSource,
  ArchiveSourceReadError,
  readArchiveDirectory,
  readArchiveEntry,
  type ArchiveEntry,
  type ArchiveSource,
} from './unzip.ts';
import type { ImportCleanupStep } from '@tidynotebook/logging';
import { createServerLogger } from '../logging.ts';

/** Writes one failed cleanup step of an import as a typed record. */
function cleanupFailed(request: FastifyRequest, step: ImportCleanupStep): void {
  createServerLogger(request.log).emit('import.cleanup_failed', { step });
}

/**
 * The most bytes of Markdown that one changeset of an import holds.
 *
 * A batch of notes is in memory while it commits, so it ends at this size as
 * well as at `maxFilesPerChangeset` files.
 */
const noteBatchBytes = 32 * mebibyte;

/**
 * The free space that an import leaves on the storage volume.
 *
 * The volume also holds the attachments and, on a small installation, the
 * database, so an import never fills it.
 */
export const archiveDiskReserveBytes = 512 * mebibyte;

/** The sentence of a body past the bound of one archive. */
function archiveTooLarge(): PayloadTooLargeError {
  return new PayloadTooLargeError(
    `The workspace archive is larger than ${String(Math.floor(maxArchiveBytes / mebibyte))} MiB.`,
  );
}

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

/** The length that a request states for its body, or `null`. */
function statedLength(request: FastifyRequest): number | null {
  const stated = Number(request.headers['content-length']);
  return Number.isSafeInteger(stated) && stated >= 0 ? stated : null;
}

/**
 * Refuses a body before it is read, by the rule of `bodyRoomRefusal`.
 *
 * It runs after the job is reserved, so the bodies of the other running
 * imports are in `otherJobBytes`.
 */
async function checkBodyRoom(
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

/** The image type that the name of an entry states, from the list of core. */
function mediaType(path: string): string | null {
  return attachmentMediaTypeOf(path);
}

async function livePaths(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
): Promise<Set<string>> {
  const paths = new Set<string>();
  let cursor: string | null = null;
  for (;;) {
    const page = await listFiles(store, actor, workspaceId, {
      cursor,
      limit: maxPageSize,
      sort: 'path',
    });
    if (!page.ok) throw new DomainProblemError(page.error);
    for (const file of page.value.files) paths.add(file.path);
    if (page.value.nextCursor === null) return paths;
    cursor = page.value.nextCursor;
  }
}

/**
 * Refuses an entry that is larger than the file that it becomes may be.
 *
 * A note is bounded by the grammar and an image by the upload bound, so an
 * export never writes a larger one, and an entry of another writer cannot
 * hold more memory than one note or one image.
 */
function checkEntrySize(entry: ArchiveEntry, attachmentBytes: number): void {
  const note = entry.path.endsWith('.md');
  const bound = note ? markdownLimits.maxInputBytes : attachmentBytes;
  if (entry.size <= bound) return;
  throw new ArchiveRefusedError(
    'archive_too_large',
    note
      ? `A note of one import holds ${String(bound / mebibyte)} MiB at the most.`
      : `An image of one import holds ${String(bound / mebibyte)} MiB at the most.`,
  );
}

/** One file of the archive that passed every check, at its stored path. */
type CheckedEntry = {
  readonly entry: ArchiveEntry;
  /** The path in NFC, as the workspace stores it. */
  readonly path: string;
  /**
   * The bytes that the workspace stores: the text after its links are
   * rewritten for a note (record 0172), the bytes of the archive for an
   * image.
   */
  readonly bytes: number;
};

/** One image that passed its inspection, with what the store needs of it. */
type CheckedImage = CheckedEntry & {
  readonly digest: string;
  readonly mediaType: AttachmentMediaType;
  readonly width: number;
  readonly height: number;
};

/** A path in NFC, or a refusal that names the kind. */
function storedPath(path: string, kind: 'note' | 'attachment'): string {
  const normalized = normalizePath(path, kind);
  if (!normalized.ok)
    throw new InvalidContentError(
      kind === 'note'
        ? 'The archive has an invalid note path.'
        : 'The archive has an invalid attachment path.',
    );
  return normalized.value;
}

/** Inspects one image of the archive in a file of its own, then removes it. */
async function inspectEntry(
  source: ArchiveSource,
  checked: CheckedEntry,
  declaredType: string,
  scratch: string,
  lease: ArchiveJobLease,
): Promise<CheckedImage> {
  const bytes = await readArchiveEntry(source, checked.entry);
  const path = join(scratch, `inspect-${randomUUID()}`);
  await mkdir(scratch, { recursive: true });
  lease.assertHeld();
  try {
    await writeFile(path, bytes, { signal: lease.signal });
    const inspection = await inspectImage(path, declaredType);
    if (!inspection.ok) throw new InvalidContentError(inspection.reason);
    return {
      ...checked,
      digest: createHash('sha256').update(bytes).digest('hex'),
      mediaType: inspection.mediaType,
      width: inspection.width,
      height: inspection.height,
    };
  } catch (error) {
    lease.assertHeld();
    throw error;
  } finally {
    await unlink(path).catch(() => undefined);
  }
}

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

/** The batches of notes that the commits take, in archive order. */
function noteBatches(
  notes: readonly CheckedEntry[],
): readonly (readonly CheckedEntry[])[] {
  const batches: CheckedEntry[][] = [];
  let batch: CheckedEntry[] = [];
  let bytes = 0;
  for (const note of notes) {
    if (
      batch.length === maxFilesPerChangeset ||
      (batch.length > 0 && bytes + note.bytes > noteBatchBytes)
    ) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(note);
    bytes += note.bytes;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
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

/** The files of an archive, checked, or the refusal that names the cause. */
async function readDirectory(
  source: ArchiveSource,
): Promise<readonly ArchiveEntry[]> {
  try {
    return await readArchiveDirectory(source);
  } catch (error) {
    // The reader names each cause it knows (issue 243). Anything else that
    // it meets is an archive it cannot read, which is never a digest that
    // does not match.
    if (
      error instanceof ArchiveRefusedError ||
      error instanceof ArchiveSourceReadError
    )
      throw error;
    throw new ArchiveRefusedError(
      'archive_invalid',
      'The file is not a zip archive that this server can read.',
    );
  }
}

function changedArchive(): ArchiveRefusedError {
  return new ArchiveRefusedError(
    'archive_invalid',
    'The ZIP archive no longer matches the import checkpoint.',
  );
}

/** Fingerprints the private attempt copy shared by every batch of this request. */
async function archiveDigest(
  source: ArchiveSource,
  lease: ArchiveJobLease,
): Promise<string> {
  const hash = createHash('sha256');
  for (let offset = 0; offset < source.size; offset += mebibyte) {
    lease.assertHeld();
    const length = Math.min(mebibyte, source.size - offset);
    const bytes = await source.read(offset, length);
    if (bytes.length !== length) throw changedArchive();
    hash.update(bytes);
  }
  lease.assertHeld();
  return hash.digest('hex');
}

/** What one import works on. */
type ImportContext = {
  readonly actor: Actor;
  readonly workspaceId: string;
  readonly store: WorkspaceStore;
  readonly attachments: AttachmentStore;
  readonly lease: ArchiveJobLease;
  readonly importId: string;
  readonly runDelete: (entry: ArchiveDelete, confirm: boolean) => Promise<void>;
  readonly acknowledge: (entry: ArchiveDelete) => Promise<void>;
  /** The folder of the files of this request, from `scratch.ts`. */
  readonly scratch: string;
};

/** What one import commits, after every check passed. */
type ImportPlan = {
  readonly notes: readonly CheckedEntry[];
  readonly images: readonly CheckedImage[];
  /** The pictures that move and the wiki links of the archive (record 0172). */
  readonly links: ArchiveLinks;
  readonly committed: number;
  readonly result: ArchiveImportResult;
};

/**
 * Checks every entry of an archive before the first commit (record 0170).
 *
 * A refusal here leaves the workspace as it was. Each note is read and parsed
 * once under the limits of the grammar, as the commit parses it, and each
 * image is inspected, so a commit later fails only for a cause of the service.
 */
async function checkArchive(
  source: ArchiveSource,
  entries: readonly ArchiveEntry[],
  context: ImportContext,
  attachmentBytes: number,
  progress: ArchiveImportProgress | null,
): Promise<ImportPlan> {
  const noteEntries: { entry: ArchiveEntry; path: string }[] = [];
  const imageEntries: { entry: ArchiveEntry; type: string }[] = [];
  const left: string[] = [];
  const manifest = entries.find((entry) => entry.path === manifestPath);
  const reserved =
    manifest && manifest.size <= 4096
      ? manifestEntries(await readArchiveEntry(source, manifest))
      : new Set<string>();
  // A note and a picture come in. The settings of a tool and every other
  // kind of file stay out, and the answer names them (record 0172).
  for (const entry of entries) {
    if (reserved.has(entry.path)) continue;
    const role = entryRole(entry.path);
    if (role === 'skipped') {
      left.push(entry.path);
      continue;
    }
    // A note has no media type and a picture has one, as the role reads it.
    const type = mediaType(entry.path);
    if (type === null)
      noteEntries.push({ entry, path: storedPath(entry.path, 'note') });
    else imageEntries.push({ entry, type });
  }
  // A picture beside a note takes its place in the attachments folder, under
  // a free name when that place is taken.
  const placed = placedPictures(
    imageEntries.map((item) => item.entry.path.normalize('NFC')),
    noteEntries.map((note) => note.path),
  );
  const imageChecks = imageEntries.map((item) => ({
    checked: {
      entry: item.entry,
      path: storedPath(
        placed.get(item.entry.path.normalize('NFC')) ?? item.entry.path,
        'attachment',
      ),
      bytes: item.entry.size,
    },
    type: item.type,
  }));
  // The workspace stores a path in NFC, so two names of one path in another
  // form are one file, and a name in another form of a live file is that file.
  const seen = new Set<string>();
  for (const path of [
    ...noteEntries.map((note) => note.path),
    ...imageChecks.map((item) => item.checked.path),
  ]) {
    if (seen.has(path))
      throw new InvalidContentError('The archive holds one path twice.');
    seen.add(path);
  }
  const total = noteEntries.length + imageChecks.length;
  if (progress && progress.total !== total) throw changedArchive();
  // Each checkpoint consumes a prefix of the immutable ZIP, with notes
  // first. Layout and links still use every entry, including that prefix.
  const committed = progress?.files ?? 0;
  const remainingNotes = noteEntries.slice(committed);
  const remainingImages = imageChecks.slice(
    Math.max(0, committed - noteEntries.length),
  );
  for (const { entry } of remainingNotes)
    checkEntrySize(entry, attachmentBytes);
  for (const { checked } of remainingImages)
    checkEntrySize(checked.entry, attachmentBytes);
  const taken = await livePaths(
    context.store,
    context.actor,
    context.workspaceId,
  );
  if (
    remainingNotes.some(({ path }) => taken.has(path)) ||
    remainingImages.some(({ checked }) => taken.has(checked.path))
  )
    throw new DomainProblemError({ code: 'path_conflict', fileIds: [] });
  const links = archiveLinks(
    noteEntries.map((note) => note.path),
    placed,
  );
  const notes: CheckedEntry[] = [];
  for (const note of remainingNotes) {
    // The text that the commit takes is the text that this check parses and
    // the room of the workspace counts.
    const original = (await readArchiveEntry(source, note.entry)).toString(
      'utf8',
    );
    try {
      const text = importedNoteText(original, note.path, links);
      parseMarkdown(text);
      notes.push({ ...note, bytes: utf8Bytes(text) });
    } catch (error) {
      // Each limit of the grammar has its own code, so the person reads the
      // real cause of the refusal and the note that has it.
      const refused = markdownLimitCode(error);
      if (refused !== null)
        throw new ImportNoteRefusedError(refused, note.path);
      throw error;
    }
  }
  const images: CheckedImage[] = [];
  for (const { checked, type } of remainingImages)
    images.push(
      await inspectEntry(source, checked, type, context.scratch, context.lease),
    );
  const contentBytes = [...notes, ...images].reduce(
    (total, item) => total + BigInt(item.bytes),
    0n,
  );
  const charge = writeChargeBytes(
    contentBytes,
    notes.length + images.length,
    noteBatches(notes).length + images.length,
  );
  const room = await context.attachments.workspaceRoom(
    context.actor,
    context.workspaceId,
  );
  if (charge > room)
    throw new DomainProblemError({ code: 'quota', fileIds: [] });
  return {
    notes,
    images,
    links,
    committed,
    result: {
      notes: noteEntries.length,
      attachments: imageEntries.length,
      skipped: skippedFiles(left),
    },
  };
}

/** Commits a checked archive with a checkpoint in each changeset. */
async function commitArchive(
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

/** A whole number of a validated request part. */
function readCount(value: unknown, key: string): number {
  const member: unknown =
    value !== null && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value))[key]
      : undefined;
  if (typeof member !== 'number' || !Number.isSafeInteger(member))
    throw new Error(`Tidy Notebook: the validated request has no ${key}.`);
  return member;
}

/** The actor of a request that may write to the workspace of its path. */
function writer(request: FastifyRequest): {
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

/** The sentence of a refusal for want of room on the disk of the server. */
function noRoom(): StorageFullError {
  return new StorageFullError(
    'The server has no room for this zip file now. Try again later, or ask the administrator for more room.',
  );
}

/**
 * Refuses `bytes` that the store cannot take and still leave
 * `archiveDiskReserveBytes`. A store that states no bound takes them.
 */
async function checkStoreRoom(
  attachments: AttachmentStore,
  bytes: number,
): Promise<void> {
  const room = await withImportStorage(() => attachments.objects.room());
  if (room !== null && room - archiveDiskReserveBytes < bytes) throw noRoom();
}

async function checkImportStartRoom(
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

async function retireAccountImports(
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

async function removeImportObjects(
  objects: ObjectStore,
  jobs: ArchiveJobs,
  prefix: string,
  signal: AbortSignal,
  assertHeld: () => void,
): Promise<void> {
  assertHeld();
  const joined: string[] = [];
  for await (const item of objects.list(prefix, signal)) {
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
}

function archiveDeleteDeadline(claim: ArchiveDeleteClaim) {
  const budgetMs = 2_000;
  return {
    signal: AbortSignal.any([claim.signal, AbortSignal.timeout(budgetMs)]),
    expiresAt: performance.now() + budgetMs,
    claim,
  };
}

async function removeRetiredIntake(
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

/** The answer to a part or a completion of an import that is not there. */
function noImport(): NotFoundError {
  return new NotFoundError(
    'The import is not on the server. Start the import again.',
  );
}

/** The refusal of parts that do not make one archive. */
function partsRefused(): ArchiveRefusedError {
  return new ArchiveRefusedError(
    'archive_invalid',
    'The parts of the zip file do not make one file. Send the zip file again.',
  );
}

async function withImportStorage<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw importStorageFailure(error);
  }
}

function importStorageFailure(error: unknown): unknown {
  return isTemporaryObjectError(error)
    ? new OperationalError(
        'unavailable',
        'The object store is temporarily unavailable.',
      )
    : error;
}

async function joinImportUpload(
  objects: ObjectStore,
  key: string,
  size: number,
  lease: ArchiveJobLease,
  upload: ArchiveImportUpload | null,
  record:
    ((parts: readonly ArchiveImportPart[] | null) => Promise<void>) | undefined,
): Promise<void> {
  const { signal } = lease;
  const previousParts = [...(upload?.previousParts ?? [])];
  let parts =
    upload === null
      ? await withImportStorage(() => objects.listParts(key, signal))
      : upload.parts;
  if (parts === null) {
    const joined = await withImportStorage(() => objects.size(key, signal));
    if (joined === null) throw noImport();
    if (joined !== size) throw partsRefused();
    if (upload === null) await record?.(null);
    return;
  }
  for (let retry = 0; retry < 3; retry += 1) {
    const problem = importPartsProblem(parts, size);
    if (problem === 'too_large') throw archiveTooLarge();
    if (problem !== null) throw partsRefused();
    const expected = parts;
    await record?.(expected);
    lease.assertHeld();
    const joined = await withImportStorage(() =>
      objects.completeUpload(key, expected, signal, {
        legacy: record === undefined,
        previousParts,
      }),
    );
    if (joined === 'completed') return;
    if (joined === 'missing') throw noImport();
    if (joined === 'corrupt') throw partsRefused();
    if (record === undefined) throw partsRefused();
    // A previous request can still publish the intake after its response
    // timed out. Retain its manifest while retrying with replacement parts.
    const refreshed = await withImportStorage(() =>
      objects.listParts(key, signal),
    );
    if (refreshed !== null) {
      previousParts.push(expected);
      parts = refreshed;
    }
  }
  throw new OperationalError(
    'unavailable',
    'The import parts are changing. Try again.',
  );
}

/**
 * Writes the body of one part to the store, under the idle bound of an
 * upload.
 *
 * The body goes through a stream of its own, so the watch sees every chunk
 * that the store reads, and a sender that stops or closes its connection
 * stops the write. The store keeps no byte of a part that did not arrive
 * whole.
 */
/** How often a part that streams in checks that its workspace still exists. */
const importAccessRecheckMs = 5_000;

function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error('The part was stopped.');
}

async function receivePart(
  request: FastifyRequest,
  attachments: AttachmentStore,
  key: string,
  partNumber: number,
  size: number,
  idleMs: number,
  requestTimeoutMs: number,
  lostAccess?: AbortSignal,
): Promise<boolean> {
  // The request feeds `body` and is never destroyed by it, so a refusal of
  // the part still reaches the sender as an answer. A sender that fails or
  // goes away ends `body` with that failure, and so the write.
  const body = new PassThrough();
  request.raw.pipe(body);
  lostAccess?.addEventListener(
    'abort',
    () => {
      request.raw.unpipe(body);
      body.destroy(abortReason(lostAccess));
    },
    { once: true },
  );
  finished(request.raw, (error) => {
    if (error) body.destroy(error);
  });
  let idleReject: (error: Error) => void = () => {};
  const idle = new Promise<never>((_resolve, reject) => {
    idleReject = reject;
  });
  idle.catch(() => undefined);
  // The watch is armed after the pipe, so no chunk of the body is lost to it.
  const watch = watchBodyIdle({
    body: request.raw,
    idleMs,
    onIdle: () => {
      const stopped = new RequestTimeoutError(
        'The import stopped. Send the zip file again.',
      );
      request.raw.unpipe(body);
      body.destroy(stopped);
      idleReject(stopped);
    },
  });
  const { objects } = attachments;
  const written =
    objects.kind === 's3'
      ? objects.writePart(
          key,
          partNumber,
          body,
          size,
          AbortSignal.timeout(Math.min(requestTimeoutMs, 2_147_483_647)),
        )
      : objects.writePart(key, partNumber, body, size);
  written.catch(() => undefined);
  try {
    return await Promise.race([written, idle]);
  } catch (error) {
    // The write ends before the answer, so a stopped part leaves no file.
    await written.catch(() => undefined);
    if (error instanceof RequestTimeoutError) throw error;
    if (
      error instanceof BodyLengthError ||
      (request.raw.destroyed && !request.raw.complete)
    )
      throw new RequestTimeoutError(
        'The part ended before all its bytes came. Send the zip file again.',
      );
    throw error;
  } finally {
    watch.stop();
    request.raw.unpipe(body);
    body.destroy();
  }
}

/**
 * Builds the handlers of the portable workspace import in parts.
 *
 * @param limits the largest image of one upload, from
 * `config.limits.attachmentBytes`, which bounds an image of an archive too,
 * the largest part of an import, from `config.limits.importPartBytes`, and
 * the longest gap between two chunks of a part, from
 * `config.limits.uploadIdleTimeoutMs`. One idle bound serves both bodies that
 * this server streams, so a deployment states it once.
 * @param scratch the folder of the files of one request, from `scratch.ts`.
 */
export function createImportHandlers(
  store: WorkspaceStore,
  attachments: AttachmentStore,
  jobs: ArchiveJobs,
  limits: {
    readonly attachmentBytes: number;
    readonly importPartBytes: number;
    readonly uploadIdleTimeoutMs: number;
    readonly requestTimeoutMs: number;
  },
  scratch: string,
  archiveIntakeV2: () => boolean,
): HandlerMap {
  const multipartDelayMs = multipartAbortDelay(limits.requestTimeoutMs);
  function closeImportIntake(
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

  async function changeImportUpload(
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

  return {
    startWorkspaceImport: async (request, reply): Promise<HandlerResult> => {
      const { actor, workspaceId } = writer(request);
      const size = readCount(request.body, 'size');
      if (size > maxArchiveBytes) throw archiveTooLarge();
      const importId = randomUUID();
      const { objects } = attachments;
      const key = importKey(workspaceId, actor.accountId, importId);
      const entry = { key, action: 'session' } as const;
      await withArchiveJobRetryAfter(reply, () =>
        jobs.serializeImportStart(actor.accountId, () =>
          changeImportUpload(request, reply, actor.accountId, async (lease) => {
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
                (tx) =>
                  tx.archiveImports().queueUploadDelete(importId, lease.id),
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
                  return tx
                    .archiveImports()
                    .confirmUpload(importId, lease.id, sessionId);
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
          }),
        ),
      );
      return {
        status: 201,
        mediaType: 'application/json',
        body: { importId, partBytes: limits.importPartBytes },
      };
    },

    sendWorkspaceImportPart: async (request): Promise<HandlerResult> => {
      const { actor, workspaceId } = writer(request);
      const importId = readText(request.params, 'importId');
      const partNumber = readCount(request.params, 'partNumber');
      const stated = statedLength(request);
      if (stated === null || stated === 0)
        throw new RequestContractError('headers', [
          {
            path: '/content-length',
            message: 'A part states the length of its bytes.',
          },
        ]);
      if (stated > limits.importPartBytes)
        throw new PayloadTooLargeError(
          `A part of an import holds ${String(limits.importPartBytes / mebibyte)} MiB at the most.`,
        );
      if (partNumber > maxImportParts)
        throw new RequestContractError('params', [
          {
            path: '/partNumber',
            message: `An import has ${String(maxImportParts)} parts at the most.`,
          },
        ]);
      const key = importKey(workspaceId, actor.accountId, importId);
      // Order the check with retirement and workspace deletion. The sender's
      // stream stays outside the workspace write lock.
      const assertOpen = (recordActivity = false) =>
        store.transact(actor, workspaceId, async (tx) => {
          const imports = tx.archiveImports();
          const { upload, result } = await imports.status(importId);
          if (upload?.closed || result) throw noImport();
          const role = await tx.role(actor.accountId);
          if (!role || !authorize(actor, workspaceId, role, 'write').ok)
            throw new ForbiddenError();
          if (recordActivity) await imports.recordPartActivity(importId);
        });
      await assertOpen();
      // A part holds the bytes of its place in the archive that the start
      // declared, and no part lies past that archive.
      const declared = await withImportStorage(() =>
        attachments.objects.declaredSize(key),
      );
      if (declared === null) throw noImport();
      const expected = importPartSize(declared, partNumber);
      if (expected === null)
        throw new RequestContractError('params', [
          {
            path: '/partNumber',
            message: 'The zip file that the import declared has no such part.',
          },
        ]);
      if (stated > expected)
        throw new PayloadTooLargeError(
          `This part of the zip file holds ${String(expected)} bytes.`,
        );
      if (stated !== expected)
        throw new RequestContractError('headers', [
          {
            path: '/content-length',
            message: `This part of the zip file holds ${String(expected)} bytes.`,
          },
        ]);
      await checkStoreRoom(attachments, stated);
      await assertOpen(true);
      const discardPart = () =>
        withImportStorage(() => attachments.objects.abortUpload(key)).catch(
          () => undefined,
        );
      // A workspace delete while the body streams stops the write.
      const lost = new AbortController();
      let checking = false;
      const watcher = setInterval(() => {
        if (checking) return;
        checking = true;
        assertOpen()
          .catch((error: unknown) => {
            // A failed check for another reason leaves the part running.
            if (
              error instanceof WorkspaceUnavailableError ||
              error instanceof ForbiddenError ||
              error instanceof NotFoundError
            )
              lost.abort(error);
          })
          .finally(() => {
            checking = false;
          });
      }, importAccessRecheckMs).unref();
      let stored: boolean;
      try {
        stored = await withImportStorage(() =>
          receivePart(
            request,
            attachments,
            key,
            partNumber,
            stated,
            limits.uploadIdleTimeoutMs,
            limits.requestTimeoutMs,
            lost.signal,
          ),
        );
      } catch (error) {
        if (!lost.signal.aborted) throw error;
        await discardPart();
        throw abortReason(lost.signal);
      } finally {
        clearInterval(watcher);
      }
      if (!stored) throw noImport();
      // Retirement can happen while the sender streams the body.
      try {
        await assertOpen(true);
      } catch (error) {
        if (
          error instanceof WorkspaceUnavailableError ||
          error instanceof ForbiddenError
        )
          await discardPart();
        throw error;
      }
      return {
        status: 200,
        mediaType: 'application/json',
        body: { partNumber, size: stated },
      };
    },

    completeWorkspaceImport: async (request, reply): Promise<HandlerResult> => {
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
        if (result)
          return {
            status: 200,
            mediaType: 'application/json',
            body: result,
            replayed: true,
          };
        throw noImport();
      }
      const initialStatus = await importStatus();
      if (initialStatus.result)
        return {
          status: 200,
          mediaType: 'application/json',
          body: initialStatus.result,
          replayed: true,
        };
      if (initialStatus.upload?.closed) return savedOrNotFound();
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
      const attemptKey = importAttemptKey(
        workspaceId,
        actor.accountId,
        importId,
        lease.id,
      );
      const runDelete = async (
        entry: ArchiveDelete,
        confirm: boolean,
      ): Promise<void> => {
        try {
          await jobs.withArchiveDeleteClaim(
            entry.key,
            AbortSignal.timeout(2_000),
            async (claim) => {
              await deleteArchiveObject(
                attachments.objects,
                entry,
                claim.signal,
              );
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
      };
      const acknowledge = (entry: ArchiveDelete) =>
        jobs.finishArchiveDelete(entry).catch(() => {
          cleanupFailed(request, 'confirm_object_removal');
        });
      let startedCopy = false;
      let copySettled = false;
      let committed = false;
      let closedIntake = false;
      let sessionId: string | null = null;
      try {
        const { result: saved, upload } = await importStatus();
        if (saved)
          return {
            status: 200,
            mediaType: 'application/json',
            body: saved,
            replayed: true,
          };
        if (upload?.closed) throw noImport();
        lease.assertHeld();
        const useIntake = archiveIntakeV2() || upload !== null;
        if (useIntake)
          sessionId =
            upload === null
              ? await withImportStorage(() =>
                  attachments.objects.uploadSession(key, lease.signal),
                )
              : upload.sessionId;
        await checkBodyRoom(
          scratch,
          size,
          maxArchiveBytes,
          lease.otherDiskBytes,
        );
        lease.assertHeld();
        await joinImportUpload(
          attachments.objects,
          key,
          size,
          lease,
          upload,
          useIntake
            ? (parts) =>
                store.transact(
                  actor,
                  workspaceId,
                  (tx) =>
                    tx.archiveImports().recordParts(importId, parts, sessionId),
                  { archiveFence: lease },
                )
            : undefined,
        );
        if (useIntake) {
          await store.transact(
            actor,
            workspaceId,
            (tx) => tx.archiveImports().queueAttemptDelete(importId, lease.id),
            { archiveFence: lease },
          );
          lease.assertHeld();
          startedCopy = true;
          const copy = await withImportStorage(() =>
            attachments.objects.copy(key, attemptKey, lease.signal),
          );
          copySettled = copy.settled;
          if (!copy.copied) throw noImport();
          const generation = await store.transact(
            actor,
            workspaceId,
            (tx) => tx.archiveImports().publish(importId, lease.id),
            { archiveFence: lease },
          );
          if (generation !== lease.id) lease.lost();
        } else {
          // Keep the existing join format during rollout and track the joined
          // ZIP so a later request can resume after a committed changeset.
          await store.transact(
            actor,
            workspaceId,
            (tx) => tx.archiveImports().recordParts(importId, null, null),
            { archiveFence: lease },
          );
        }
        lease.assertHeld();
        const sourceKey = useIntake ? attemptKey : key;
        const objects = attachments.objects;
        const openLocalArchive = useIntake
          ? objects.openLocalArchive
          : undefined;
        const handle = openLocalArchive
          ? await withImportStorage(() =>
              openLocalArchive(sourceKey, lease.signal),
            )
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
          const progress = upload?.progress ?? null;
          if (progress && progress.digest !== digest) throw changedArchive();
          const context = {
            actor,
            workspaceId,
            store,
            attachments,
            scratch,
            lease,
            importId,
            runDelete,
            acknowledge,
          };
          const plan = await checkArchive(
            source,
            entries,
            context,
            limits.attachmentBytes,
            progress,
          );
          lease.assertHeld();
          const result = await commitArchive(source, plan, context, {
            id: importId,
            digest,
            legacy: !useIntake,
          });
          committed = true;
          return {
            status: 200,
            mediaType: 'application/json',
            body: result,
          };
        } finally {
          await handle.close().catch(() => {
            cleanupFailed(request, 'close_scratch_file');
          });
        }
      } catch (error) {
        if (error instanceof NotFoundError) {
          const { result } = await importStatus();
          if (result)
            return {
              status: 200,
              mediaType: 'application/json',
              body: result,
              replayed: true,
            };
        }
        if (error instanceof ArchiveCommitUnknownError) throw error;
        const failure = importStorageFailure(
          error instanceof ArchiveSourceReadError ? error.cause : error,
        );
        const { status } = classifyError(failure);
        if (
          status >= 400 &&
          status < 500 &&
          ![408, 423, 429].includes(status)
        ) {
          try {
            lease.assertHeld();
            closedIntake = await closeImportIntake(
              actor,
              workspaceId,
              importId,
              lease,
              true,
            );
          } catch (error) {
            if (!(error instanceof ArchiveJobLeaseLostError)) throw error;
          }
          if (!closedIntake)
            throw new ImportStateError(failure, 'import_retained');
        } else lease.assertHeld();
        throw failure;
      } finally {
        const removeAttempt = async () => {
          if (!startedCopy) return;
          const entry = { key: attemptKey, action: 'object' } as const;
          // An unconfirmed copy can appear after this delete succeeds.
          await runDelete(entry, copySettled);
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
    },

    abortWorkspaceImport: async (request, reply): Promise<HandlerResult> => {
      const { actor, workspaceId } = writer(request);
      const importId = readText(request.params, 'importId');
      const key = importKey(workspaceId, actor.accountId, importId);
      const { objects } = attachments;
      await changeImportUpload(
        request,
        reply,
        actor.accountId,
        async (lease) => {
          await closeImportIntake(actor, workspaceId, importId, lease, false);
          try {
            await removeRetiredIntake(
              objects,
              jobs,
              key,
              lease.signal,
              multipartDelayMs,
              'cancel',
            );
            await removeImportObjects(
              objects,
              jobs,
              importAttemptPrefix(workspaceId, actor.accountId, importId),
              lease.signal,
              lease.assertHeld,
            );
          } catch (error) {
            throw new ImportStateError(
              importStorageFailure(error),
              'import_closed',
            );
          }
        },
      );
      return {
        status: 200,
        mediaType: 'application/json',
        body: { removed: true },
      };
    },
  };
}
