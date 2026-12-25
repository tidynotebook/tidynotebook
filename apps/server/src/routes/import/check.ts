import { createHash, randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type Actor,
  type ArchiveImportProgress,
  attachmentMediaTypeOf,
  listFiles,
  maxPageSize,
  normalizePath,
  type WorkspaceStore,
  permitNewPaths,
} from '@tidynotebook/core';
import {
  checkNote,
  markdownLimitCode,
  writeChargeBytes,
} from '@tidynotebook/storage-server';
import { mebibyte } from '../../config.ts';
import { inspectImage } from '../../jobs/inspect-image.ts';
import {
  ArchiveRefusedError,
  DomainProblemError,
  ImportNoteRefusedError,
  InvalidContentError,
  unwrapDomain,
} from '../../plugins/problem.ts';
import type { ArchiveJobLease } from '../archive-jobs.ts';
import { manifestEntries, manifestPath } from '../archive-manifest.ts';
import {
  archiveLinks,
  entryRole,
  importedNoteText,
  markdownLimits,
  placedPictures,
  skippedFiles,
  utf8Bytes,
} from '@tidynotebook/markdown';
import {
  type ArchiveEntry,
  type ArchiveSource,
  ArchiveSourceReadError,
  readArchiveDirectory,
  readArchiveEntry,
} from '../unzip.ts';
import { changedArchive } from './failures.ts';
import {
  type CheckedEntry,
  type CheckedImage,
  type ImportContext,
  type ImportPlan,
  noteBatches,
} from './plan.ts';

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

/** The files of an archive, checked, or the refusal that names the cause. */
export async function readDirectory(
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

/** Fingerprints the private attempt copy shared by every batch of this request. */
export async function archiveDigest(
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

/**
 * Refuses a note with a NUL character, which the database cannot store. A text
 * in UTF-16 has one beside most letters.
 */
export function checkPlainText(text: string, path: string): void {
  if (!text.includes('\0')) return;
  throw new InvalidContentError(
    `The note "${path.replace(/\.md$/, '')}" in the zip file is not plain UTF-8 text. Save it as UTF-8, then import again.`,
  );
}

/**
 * Checks every entry of an archive before the first commit.
 *
 * A refusal here leaves the workspace as it was. Each note is read and parsed
 * once under the limits of the grammar, as the commit parses it, and each
 * image is inspected, so a commit later fails only for a cause of the service.
 */
export async function checkArchive(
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
  // kind of file stay out, and the answer names them.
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
  // An import saves in more than one changeset, so it asks for all its files
  // before the first one.
  unwrapDomain(
    await permitNewPaths(context.store, context.actor, context.workspaceId, [
      ...remainingNotes.map(({ path }) => path),
      ...remainingImages.map(({ checked }) => checked.path),
    ]),
  );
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
    checkPlainText(original, note.path);
    try {
      const text = importedNoteText(original, note.path, links);
      await checkNote(text);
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
