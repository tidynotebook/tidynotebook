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
import type { WorkspaceStore } from '@tidynotebook/core';
import type { AttachmentStore } from '@tidynotebook/storage-server';
import { multipartAbortDelay } from '../jobs/object-cleanup.ts';
import type { HandlerMap } from '../plugins/register.ts';
import type { ArchiveJobs } from './archive-jobs.ts';
import { abortImport } from './import/abort.ts';
import { completeImport } from './import/complete.ts';
import type { ImportService } from './import/intake.ts';
import { sendImportPart } from './import/part.ts';
import { startImport } from './import/start.ts';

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
  limits: ImportService['limits'],
  scratch: string,
  archiveIntakeV2: () => boolean,
): HandlerMap {
  const service: ImportService = {
    store,
    attachments,
    jobs,
    limits,
    scratch,
    archiveIntakeV2,
    multipartDelayMs: multipartAbortDelay(limits.requestTimeoutMs),
  };
  return {
    startWorkspaceImport: (request, reply) =>
      startImport(service, request, reply),
    sendWorkspaceImportPart: (request) => sendImportPart(service, request),
    completeWorkspaceImport: (request, reply) =>
      completeImport(service, request, reply),
    abortWorkspaceImport: (request, reply) =>
      abortImport(service, request, reply),
  };
}
