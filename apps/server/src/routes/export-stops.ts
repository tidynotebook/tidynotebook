/**
 * Why a download of an export stopped before its end.
 *
 * The answer has its status and its length before the first byte, so a failure
 * can only break the download. The person sees no reason, and this record is
 * the one place that has it.
 */
import { isOperationalError } from '@tidynotebook/core';
import type { ExportStopReason, Logger } from '@tidynotebook/logging';
import {
  ArchiveBackendUnconfirmedError,
  WorkspaceUnavailableError,
} from '@tidynotebook/storage-server';
import { ArchiveJobLeaseLostError } from '../plugins/busy.ts';

/** A planned file that the archive cannot hold any more. */
export class ExportStoppedError extends Error {
  readonly reason: ExportStopReason;

  constructor(reason: ExportStopReason, options?: ErrorOptions) {
    super(`Tidy Notebook: an export stopped (${reason}).`, options);
    this.name = 'ExportStoppedError';
    this.reason = reason;
  }
}

function knownReason(error: unknown): ExportStopReason | null {
  if (error instanceof ExportStoppedError) return error.reason;
  if (error instanceof ArchiveJobLeaseLostError) return 'lease_lost';
  if (error instanceof WorkspaceUnavailableError) return 'access_lost';
  if (
    isOperationalError(error) ||
    error instanceof ArchiveBackendUnconfirmedError
  )
    return 'database_error';
  return null;
}

/** A failure of a read of an image, which names the storage when it is one. */
export function imageReadFailure(error: unknown, signal: AbortSignal): unknown {
  return signal.aborted || knownReason(error) !== null
    ? error
    : new ExportStoppedError('storage_error', { cause: error });
}

/**
 * Writes the first reason of one download. A person who closes the connection
 * is not a failure.
 */
export function exportStopRecorder(
  log: Pick<Logger, 'emit'>,
  isClientGone: () => boolean,
): (error: unknown) => void {
  let isSettled = false;
  return (error) => {
    if (isSettled) return;
    isSettled = true;
    if (isClientGone() && !(error instanceof ArchiveJobLeaseLostError)) return;
    log.emit('export.stopped', {
      reason: knownReason(error) ?? 'unexpected',
    });
  };
}

/** The entries of an archive, with a record of the failure that ends them. */
export async function* recordedEntries<T>(
  entries: AsyncIterable<T>,
  record: (error: unknown) => void,
): AsyncGenerator<T> {
  try {
    yield* entries;
  } catch (error) {
    record(error);
    throw error;
  }
}
