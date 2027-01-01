/** How often an export asks the storage which pictures it holds. */
import type { ExportUncheckedReason } from '@tidynotebook/logging';
import type {
  ArchivePlanRow,
  AttachmentStore,
  ObjectStore,
} from '@tidynotebook/storage-server';
import type { AttemptCounter } from '../plugins/attempt-store.ts';

const hourMs = 3_600_000;

/** The looks of one account in one hour, for checks and unchecked downloads. */
export const looksPerHour = 30;

/**
 * The looks for downloads whose check named missing pictures. Such a download
 * must look again to find the same pictures, or its part counts as changed, so
 * there is more room for them than for the checks.
 */
export const checkedLooksPerHour = 40;

/** The pictures that are not in the storage, or why nobody can say it. */
export type ExportLook = ReadonlySet<string> | ExportUncheckedReason;

/**
 * Looks for the pictures of an export. An account that used its looks gets its
 * export with no look, and never a refusal.
 */
export function exportLooks(
  attachments: Pick<AttachmentStore, 'missingImages'> & {
    readonly objects: Pick<ObjectStore, 'kind'>;
  },
  attempts: Pick<AttemptCounter, 'count'>,
) {
  return async (
    accountId: string,
    workspaceId: string,
    files: readonly ArchivePlanRow[],
    isCheckedDownload: boolean,
    signal: AbortSignal,
  ): Promise<ExportLook> => {
    if (
      attachments.objects.kind === 's3' &&
      files.some(({ image }) => image !== null)
    ) {
      const { current } = await attempts.count(
        `export-looks${isCheckedDownload ? '-checked' : ''}:${accountId}`,
        hourMs,
        Date.now(),
      );
      if (current > (isCheckedDownload ? checkedLooksPerHour : looksPerHour))
        return 'look_limit';
    }
    return attachments.missingImages(workspaceId, files, signal);
  };
}

/**
 * Whether the check of this download named no missing picture. The download
 * then holds what its check promised, and it needs no look of its own.
 */
export function isCheckedWhole(
  method: string,
  part: {
    readonly cursor: string;
    readonly digest: string | undefined;
  } | null,
  digestOf: (cursor: string) => string,
): boolean {
  return (
    method === 'GET' &&
    part?.digest !== undefined &&
    part.digest === digestOf(part.cursor)
  );
}
