/** The files of an export: which ones it can hold, and their bytes. */
import { Buffer } from 'node:buffer';
import type { Readable } from 'node:stream';
import { missingPicturesPath } from '@tidynotebook/markdown';
import type {
  ArchivePlanRow,
  AttachmentStore,
  UncheckedImages,
} from '@tidynotebook/storage-server';
import { ExportStoppedError, imageReadFailure } from './export-stops.ts';
import type { ZipEntry } from './zip.ts';

/** How many planned entries can supply Markdown in one database read. */
const exportReadBatchSize = 16;

/** The text in the archive that names the pictures that are not in it. */
function missingPicturesText(
  paths: readonly string[],
  isPart: boolean,
): Buffer {
  return Buffer.from(
    [
      `The server does not have the image data of these pictures, so they are not in this archive. ${isPart ? 'This is one part of your export, and the notes of this part are complete.' : 'Your notes are complete.'}`,
      '',
      'A device that showed a picture before can still have it. Do not delete the app data on your devices.',
      '',
      'Pictures:',
      ...paths,
      '',
    ].join('\n'),
    'utf8',
  );
}

export type ExportFiles = {
  /** The files whose bytes the server holds. */
  readonly files: readonly ArchivePlanRow[];
  readonly missing: readonly ArchivePlanRow[];
  /** Why the storage did not say which pictures it holds, or `null`. */
  readonly unchecked: UncheckedImages | null;
  /** The entry that names the missing pictures, when there are some. */
  readonly notice: { readonly path: string; readonly bytes: Buffer } | null;
};

/** Leaves the pictures out that the server cannot find, and names them. */
export async function exportFiles(
  attachments: Pick<AttachmentStore, 'missingImages'>,
  workspaceId: string,
  planned: readonly ArchivePlanRow[],
  isPart: boolean,
  signal: AbortSignal,
): Promise<ExportFiles> {
  const gone = await attachments.missingImages(workspaceId, planned, signal);
  if (typeof gone === 'string')
    return { files: planned, missing: [], unchecked: gone, notice: null };
  if (gone.size === 0)
    return { files: planned, missing: [], unchecked: null, notice: null };
  const missing = planned.filter(({ fileId }) => gone.has(fileId));
  return {
    files: planned.filter(({ fileId }) => !gone.has(fileId)),
    missing,
    unchecked: null,
    notice: {
      path: missingPicturesPath,
      bytes: missingPicturesText(
        missing.map(({ path }) => path),
        isPart,
      ),
    },
  };
}

/** The whole content of one readable stream. */
async function readAll(stream: Readable): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const chunk of stream)
    parts.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(parts);
}

/** The reads of one export, for its person and its workspace. */
export type ExportReader = {
  readonly notes: (
    revisionIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
  readonly image: (
    revisionId: string,
  ) => Promise<{ readonly stream: Readable } | null>;
  readonly isPermitted: () => Promise<boolean>;
  /** Throws when the export must not go on. */
  readonly assertHeld: () => void;
  readonly signal: AbortSignal;
};

/**
 * The entries of the planned archive, in plan order.
 *
 * Each entry is the planned revision, which never changes, so the archive
 * holds exactly the bytes that the plan counted. A revision that a purge
 * removed while the archive streams stops the answer.
 */
export async function* plannedEntries(
  { notes, image, isPermitted, assertHeld, signal }: ExportReader,
  plan: readonly ArchivePlanRow[],
): AsyncGenerator<ZipEntry> {
  // A read answers nothing for a file that is gone and for a lost access.
  const gone = async (
    reason: 'missing_bytes' | 'missing_note',
  ): Promise<ExportStoppedError> =>
    new ExportStoppedError((await isPermitted()) ? reason : 'access_lost');

  const readImage = async (revisionId: string): Promise<Buffer> => {
    let bytes: Buffer | null;
    try {
      const found = await image(revisionId);
      bytes = found === null ? null : await readAll(found.stream);
    } catch (error) {
      throw imageReadFailure(error, signal);
    }
    if (bytes === null) throw await gone('missing_bytes');
    return bytes;
  };

  for (let offset = 0; offset < plan.length; offset += exportReadBatchSize) {
    assertHeld();
    const batch = plan.slice(offset, offset + exportReadBatchSize);
    const texts = await notes(
      batch
        .filter((row) => row.kind === 'note')
        .map((row) => row.headRevisionId),
    );
    for (const row of batch) {
      assertHeld();
      let bytes: Buffer;
      if (row.kind === 'attachment')
        bytes = await readImage(row.headRevisionId);
      else {
        const text = texts.get(row.headRevisionId);
        if (text === undefined) throw await gone('missing_note');
        bytes = Buffer.from(text, 'utf8');
      }
      if (bytes.length !== row.size)
        throw new ExportStoppedError('changed_size');
      yield { path: row.path, bytes, modified: row.updatedAt };
    }
  }
}
