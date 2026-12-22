import {
  type Actor,
  type ArchiveImportResult,
  type AttachmentMediaType,
  maxFilesPerChangeset,
  type WorkspaceStore,
} from '@tidynotebook/core';
import type {
  ArchiveDelete,
  AttachmentStore,
} from '@tidynotebook/storage-server';
import { mebibyte } from '../../config.ts';
import type { ArchiveJobLease } from '../archive-jobs.ts';
import type { ArchiveLinks } from '../import-layout.ts';
import type { ArchiveEntry } from '../unzip.ts';

/** One file of the archive that passed every check, at its stored path. */
export type CheckedEntry = {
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
export type CheckedImage = CheckedEntry & {
  readonly digest: string;
  readonly mediaType: AttachmentMediaType;
  readonly width: number;
  readonly height: number;
};

/** What one import works on. */
export type ImportContext = {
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
export type ImportPlan = {
  readonly notes: readonly CheckedEntry[];
  readonly images: readonly CheckedImage[];
  /** The pictures that move and the wiki links of the archive (record 0172). */
  readonly links: ArchiveLinks;
  readonly committed: number;
  readonly result: ArchiveImportResult;
};

/**
 * The most bytes of Markdown that one changeset of an import holds.
 *
 * A batch of notes is in memory while it commits, so it ends at this size as
 * well as at `maxFilesPerChangeset` files.
 */
const noteBatchBytes = 32 * mebibyte;

/** The batches of notes that the commits take, in archive order. */
export function noteBatches(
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
