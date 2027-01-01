import type { FastifyRequest } from 'fastify';
import { maxArchiveBytes, OperationalError } from '@tidynotebook/core';
import type { ImportCleanupStep } from '@tidynotebook/logging';
import { isTemporaryObjectError } from '@tidynotebook/storage-server';
import { mebibyte } from '../../config.ts';
import { createServerLogger } from '../../logging.ts';
import {
  ArchiveRefusedError,
  NotFoundError,
  PayloadTooLargeError,
  StorageFullError,
} from '../../plugins/problem.ts';

/** Writes one failed cleanup step of an import as a typed record. */
export function cleanupFailed(
  request: FastifyRequest,
  step: ImportCleanupStep,
): void {
  createServerLogger(request.log).emit('import.cleanup_failed', { step });
}

/** The sentence of a body past the bound of one archive. */
export function archiveTooLarge(): PayloadTooLargeError {
  return new PayloadTooLargeError(
    `The workspace archive is larger than ${String(Math.floor(maxArchiveBytes / mebibyte))} MiB.`,
  );
}

/** The sentence of a refusal for want of room on the disk of the server. */
export function noRoom(): StorageFullError {
  return new StorageFullError(
    'The server has no room for this zip file now. Try again later, or ask the administrator for more room.',
  );
}

export function changedArchive(): ArchiveRefusedError {
  return new ArchiveRefusedError(
    'archive_invalid',
    'The ZIP archive no longer matches the import checkpoint.',
  );
}

/** The answer to a part or a completion of an import that is not there. */
export function noImport(): NotFoundError {
  return new NotFoundError(
    'The import is not on the server. Start the import again.',
  );
}

/** The refusal of parts that do not make one archive. */
export function partsRefused(): ArchiveRefusedError {
  return new ArchiveRefusedError(
    'archive_invalid',
    'The parts of the zip file do not make one file. Send the zip file again.',
  );
}

export async function withImportStorage<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw importStorageFailure(error);
  }
}

export function importStorageFailure(error: unknown): unknown {
  return isTemporaryObjectError(error)
    ? new OperationalError(
        'unavailable',
        'The object store is temporarily unavailable.',
        { fault: 'object_store_unavailable' },
      )
    : error;
}
