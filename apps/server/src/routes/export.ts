/**
 * Handlers of the two export operations.
 *
 * Export is the promise that the file is the document: nothing is stored that
 * the person cannot take away as plain Markdown. One note leaves as one
 * Markdown file, and the whole workspace leaves as a zip of Markdown files in
 * their folders, each live image, a manifest and a task backup. Nothing in an
 * archive needs this application to be read again.
 *
 * The export of a workspace plans its archive before its first byte: the
 * path and the size of the head of every live file. A workspace past a bound of
 * the format is refused at once with an answer of its own. Otherwise the answer
 * states the exact length and streams the archive from the planned revisions,
 * one note or one image in memory at a time. A picture whose bytes the server
 * does not have stays out, and a text in the archive names it. `inspectWorkspaceExport`, the HEAD
 * of the same address, plans and sends no body.
 */
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { addAbortListener } from 'node:events';
import { addAbortSignal, PassThrough } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Actor, WorkspaceStore } from '@tidynotebook/core';
import {
  archiveBytesAllowed,
  archiveNamesAllowed,
  maxArchiveBytes,
  maxArchiveEntries,
  readFile,
} from '@tidynotebook/core';
import type { ExportUncheckedReason, Logger } from '@tidynotebook/logging';
import type {
  ArchivePlanRow,
  AttachmentStore,
} from '@tidynotebook/storage-server';
import {
  ArchiveBackendUnconfirmedError,
  taskArchiveRecoveryMs,
} from '@tidynotebook/storage-server';
import {
  manifestPath,
  tasksPath,
  workspaceManifest,
} from './archive-manifest.ts';
import { readableAreas, requireActor } from '../auth/actor.ts';
import {
  AttemptCounters,
  type AttemptCounter,
} from '../plugins/attempt-store.ts';
import { createServerLogger } from '../logging.ts';
import {
  exportFiles,
  plannedEntries,
  type ExportFiles,
  type ExportReader,
} from './export-files.ts';
import { exportLooks, isCheckedWhole } from './export-looks.ts';
import { exportStopRecorder, recordedEntries } from './export-stops.ts';
import { readOptionalText, readText } from './files.ts';
import {
  DomainProblemError,
  ExportPartChangedError,
  ExportTooLargeError,
  ForbiddenError,
  NotFoundError,
  RequestContractError,
  RequestTimeoutError,
  unwrapDomain,
} from '../plugins/problem.ts';
import {
  contentDisposition,
  dispositionKind,
  downloadName,
} from '../plugins/content-disposition.ts';
import {
  noContent,
  type HandlerMap,
  type HandlerResult,
} from '../plugins/register.ts';
import {
  reserveArchiveJob,
  type ArchiveJobLease,
  type ArchiveJobs,
} from './archive-jobs.ts';
import { archiveLength, zipArchive, type ZipEntry } from './zip.ts';

/** Media type of one exported note. */
const markdownMediaType = 'text/markdown';

/** Media type of the whole workspace export. */
const archiveMediaType = 'application/zip';

/** Download name of the export of a workspace whose name gives none. */
const archiveFallback = 'notes.zip';

/** The download name of an export, or of one part of it. */
export function archiveName(workspace: string, part: number | null): string {
  const name = workspace.replace(/[/\\]/g, '-').trim() || 'notes';
  return part === null ? `${name}.zip` : `${name} part ${String(part)}.zip`;
}

/** How many files one page of the export plan reads. */
const planPageSize = 1000;
const maxExportPartBytes = 256 * 1024 * 1024;
const exportPartHeader = 'notesapp-export-part';
const nextExportPartHeader = 'notesapp-next-export-part';
const missingPicturesHeader = 'notesapp-missing-pictures';

function readPart(part: string | null): {
  after: string | null;
  number: number;
  cursor: string;
  digest: string | undefined;
} | null {
  if (part === null) return null;
  const [cursor, digest, extra] = part.split('.');
  if (
    cursor === undefined ||
    extra !== undefined ||
    (digest !== undefined && !/^[0-9a-f]{64}$/.test(digest))
  )
    throw invalidPart();
  if (cursor === 'start') return { after: null, number: 1, cursor, digest };
  const [numberText, after, trailing] = cursor.split('_');
  const number = Number(numberText);
  if (
    Number.isSafeInteger(number) &&
    number > 1 &&
    trailing === undefined &&
    after !== undefined &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(after)
  )
    return { after, number, cursor, digest };
  throw invalidPart();
}

/** Whether an export has more than this part. */
function isOneOfMore(
  part: { readonly number: number } | null,
  next: string | null,
): boolean {
  return part !== null && (part.number > 1 || next !== null);
}

function invalidPart(): RequestContractError {
  return new RequestContractError('query', [
    { path: '/part', message: 'Use the cursor from the previous export part.' },
  ]);
}

/**
 * The header of one export download.
 *
 * Neither export is an image, so `dispositionKind` answers `attachment` for
 * both and the browser saves the file. The name is encoded by the one
 * function of `plugins/content-disposition.ts`, so the export path and the
 * attachment path cannot drift apart.
 */
function exportDisposition(input: {
  readonly path: string;
  readonly mediaType: string;
  readonly fallback: string;
}): string {
  return contentDisposition({
    kind: dispositionKind(input.mediaType),
    name: downloadName(input.path),
    fallback: input.fallback,
  });
}

/**
 * The refusal of a planned archive past a bound of the format, or `null`. The
 * plan is checked before the first byte, so a refusal is an answer of its own
 * and never a download that stops in the middle.
 */
export function exportRefusal(
  plan: readonly { readonly path: string; readonly size: number }[],
): ExportTooLargeError | null {
  if (plan.length > maxArchiveEntries)
    return new ExportTooLargeError(
      `One zip archive holds ${String(maxArchiveEntries)} files at the most. Move some notes to another workspace, then export each workspace.`,
    );
  if (!archiveBytesAllowed(archiveLength(plan)))
    return new ExportTooLargeError(
      `One zip archive holds ${String(Math.floor(maxArchiveBytes / (1024 * 1024)))} MiB at the most. Move some notes to another workspace, then export each workspace.`,
    );
  // An import keeps the names of an archive together, so an export writes
  // no archive whose names it would refuse.
  const names = plan.reduce(
    (total, entry) => total + Buffer.byteLength(entry.path, 'utf8'),
    0,
  );
  if (!archiveNamesAllowed(names))
    return new ExportTooLargeError(
      'The names of the notes and folders are too long together for one zip archive. Move some notes to another workspace, then export each workspace.',
    );
  return null;
}

/**
 * Refuses an export that a page of another site asked for.
 *
 * The browser reads the export address itself, with the session cookie, and
 * a GET changes nothing but the job of the account. The cookie is
 * `SameSite=Lax`, so a request of a page of another site carries it only as
 * the navigation of a whole window, and the browser states that navigation in
 * `Sec-Fetch-Site`. Such a request starts no job. A caller that is not a
 * browser states no such header and is answered as before.
 */
function refuseCrossSite(request: FastifyRequest): void {
  if (request.headers['sec-fetch-site'] === 'cross-site')
    throw new ForbiddenError(
      'An export starts from a page of this installation only.',
    );
}

/** The headers of an archive answer and of its check. */
function archiveHeaders({
  workspace,
  length,
  part,
  next,
  checkedPart,
  missingPictures,
}: {
  readonly workspace: string;
  readonly length: number;
  readonly part: number | null;
  readonly next: string | null;
  readonly checkedPart: string | null;
  readonly missingPictures: number;
}): [string, string][] {
  return [
    [
      'content-disposition',
      exportDisposition({
        path: archiveName(workspace, part),
        mediaType: archiveMediaType,
        fallback: archiveFallback,
      }),
    ],
    ['content-length', String(length)],
    ['cache-control', 'no-store'],
    ...(checkedPart === null
      ? []
      : [[exportPartHeader, checkedPart] satisfies [string, string]]),
    ...(next === null
      ? []
      : [[nextExportPartHeader, next] satisfies [string, string]]),
    ...(missingPictures === 0
      ? []
      : [
          [missingPicturesHeader, String(missingPictures)] satisfies [
            string,
            string,
          ],
        ]),
  ];
}

/** Refuses a file that has the name of an entry that the export writes. */
function refuseOwnNames(
  files: readonly ArchivePlanRow[],
  includeTasks: boolean,
): void {
  const conflicts = files.filter(
    (row) =>
      row.path === manifestPath || (includeTasks && row.path === tasksPath),
  );
  if (conflicts.length)
    throw new DomainProblemError({
      code: 'path_conflict',
      fileIds: conflicts.map((row) => row.fileId),
    });
}

/** What one checked part holds, so its download is the same archive. */
function partDigest(
  workspaceId: string,
  cursor: string,
  includeTasks: boolean,
  planned: readonly ArchivePlanRow[],
  missing: readonly ArchivePlanRow[],
  next: string | null,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        workspaceId,
        cursor,
        includeTasks,
        planned.map(({ fileId, headRevisionId, path, size }) => [
          fileId,
          headRevisionId,
          path,
          size,
        ]),
        next,
        ...missing.map(({ fileId }) => fileId),
      ]),
    )
    .digest('hex');
}

/** The cursor that names a checked part, or a refusal when it changed. */
function checkedCursor(
  method: string,
  part: ReturnType<typeof readPart>,
  digestOf: (cursor: string) => string,
): string | null {
  if (part === null || (method !== 'HEAD' && part.digest === undefined))
    return null;
  const digest = digestOf(part.cursor);
  if (part.digest !== undefined && part.digest !== digest)
    throw new ExportPartChangedError();
  return `${part.cursor}.${digest}`;
}

/** The reads of the files of one export, for its person. */
function exportReader(
  attachments: AttachmentStore,
  actor: Actor,
  workspaceId: string,
  lease: ArchiveJobLease,
  signal: AbortSignal,
  trackRead: <T>(read: Promise<T>) => Promise<T>,
): ExportReader {
  return {
    notes: (ids) =>
      trackRead(
        attachments.readArchiveNotes(actor, workspaceId, ids, signal, lease),
      ),
    image: (id) =>
      trackRead(
        attachments.readAttachmentRevision(
          actor,
          workspaceId,
          id,
          signal,
          lease,
        ),
      ),
    isPermitted: async () => {
      const permitted = await trackRead(
        attachments.permitArchiveRead(actor, workspaceId, signal, lease),
      );
      return permitted.ok;
    },
    assertHeld: () => {
      signal.throwIfAborted();
      lease.assertHeld();
    },
    signal,
  };
}

/** What the text about missing pictures takes in the plan of an archive. */
const sizeOfNotice = ({ path, bytes }: NonNullable<ExportFiles['notice']>) => ({
  path,
  size: bytes.length,
});

/** Records what the look at the storage gave for one export. */
function recordLook(
  log: Pick<Logger, 'emit'>,
  look: {
    readonly unchecked: ExportUncheckedReason | null;
    readonly missingPictures: number;
  },
): void {
  if (look.unchecked !== null)
    log.emit('export.unchecked', { reason: look.unchecked });
  if (look.missingPictures > 0)
    log.emit('export.incomplete', { count: look.missingPictures });
}

function release(lease: ArchiveJobLease, failure?: unknown) {
  return lease
    .release(
      failure instanceof ArchiveBackendUnconfirmedError ? failure : undefined,
    )
    .catch(() => undefined);
}

async function closeAndRelease(
  close: () => Promise<void> | undefined,
  lease: ArchiveJobLease,
) {
  try {
    await close();
  } catch (error) {
    await release(lease, error);
    throw error;
  }
  await lease.release();
}

/** Builds the export handlers. */
export function createExportHandlers(
  store: WorkspaceStore,
  attachments: AttachmentStore,
  jobs: ArchiveJobs,
  options: {
    /** Where the looks are counted. A test counts in its own memory. */
    readonly attempts?: AttemptCounter;
  } = {},
): HandlerMap {
  const look = exportLooks(
    attachments,
    options.attempts ?? new AttemptCounters(),
  );

  /** Every live file of the workspace with the size of its head. */
  async function planArchive(
    actor: Actor,
    workspaceId: string,
    signal: AbortSignal,
    lease: ArchiveJobLease,
  ): Promise<readonly ArchivePlanRow[]> {
    const rows: ArchivePlanRow[] = [];
    let after: string | null = null;
    for (;;) {
      signal.throwIfAborted();
      const page = await attachments.archivePlan(
        actor,
        workspaceId,
        after,
        planPageSize,
        'path',
        signal,
        lease,
      );
      rows.push(...page);
      // One more file than the format holds is enough to refuse the export.
      if (page.length < planPageSize || rows.length > maxArchiveEntries)
        return rows;
      after = page.at(-1)?.path ?? null;
    }
  }

  async function planPart(
    actor: Actor,
    workspaceId: string,
    part: NonNullable<ReturnType<typeof readPart>>,
    signal: AbortSignal,
    lease: ArchiveJobLease,
  ) {
    const page = await attachments.archivePlan(
      actor,
      workspaceId,
      part.after,
      planPageSize + 1,
      'id',
      signal,
      lease,
    );
    let bytes = 0;
    const files: ArchivePlanRow[] = [];
    for (const row of page) {
      if (
        files.length === planPageSize ||
        (files.length > 0 && bytes + row.size > maxExportPartBytes)
      )
        break;
      bytes += row.size;
      files.push(row);
    }
    const last = files.at(-1);
    const next =
      last === undefined || files.length === page.length
        ? null
        : `${part.number + 1}_${last.fileId}`;
    return { files, next };
  }

  async function planRequest(
    request: FastifyRequest,
    actor: Actor,
    lease: ArchiveJobLease,
    signal: AbortSignal,
  ) {
    const workspaceId = readText(request.params, 'workspaceId');
    signal.throwIfAborted();
    lease.assertHeld();
    const workspace = unwrapDomain(
      await attachments.permitArchiveRead(actor, workspaceId, signal, lease),
    );
    const areas = readableAreas(request);
    const part = readPart(readOptionalText(request.query, 'part'));
    const includeTasks = areas.tasks && (part === null || part.after === null);
    signal.throwIfAborted();
    lease.assertHeld();
    const { files: planned, next } =
      areas.notes && part !== null
        ? await planPart(actor, workspaceId, part, signal, lease)
        : {
            files: areas.notes
              ? await planArchive(actor, workspaceId, signal, lease)
              : [],
            next: null,
          };
    // The look can take seconds, so it ends before the tasks open a transaction.
    const digestOf = (missing: readonly ArchivePlanRow[]) => (cursor: string) =>
      partDigest(workspaceId, cursor, includeTasks, planned, missing, next);
    const gone = isCheckedWhole(request.method, part, digestOf([]))
      ? new Set<string>()
      : await look(
          actor.accountId,
          workspaceId,
          planned,
          request.method === 'GET' && part?.digest !== undefined,
          signal,
        );
    const { files, missing, unchecked, notice } = exportFiles(
      gone,
      planned,
      isOneOfMore(part, next),
    );
    signal.throwIfAborted();
    lease.assertHeld();
    // HEAD and the native download are separate requests. The checked cursor
    // binds the download to the boundary that HEAD offered for the next part.
    const checkedPart = checkedCursor(request.method, part, digestOf(missing));
    refuseOwnNames(files, includeTasks);
    const manifest = workspaceManifest(includeTasks);
    const entries = [
      ...files.map(({ path, size }) => ({ path, size })),
      { path: manifestPath, size: manifest.length },
    ];
    if (notice !== null) entries.push(sizeOfNotice(notice));
    if (includeTasks) entries.push({ path: tasksPath, size: 0 });
    const refusal = exportRefusal(entries);
    if (refusal) throw refusal;
    signal.throwIfAborted();
    lease.assertHeld();
    const taskArchive = includeTasks
      ? await attachments.taskArchive(actor, workspaceId, signal, lease)
      : null;
    try {
      let size = 0;
      let checksum = 0;
      const room = maxArchiveBytes - archiveLength(entries);
      if (taskArchive) {
        for await (const chunk of taskArchive.read(signal)) {
          size += chunk.length;
          if (size > room)
            throw new ExportTooLargeError(
              'The workspace is too large for one zip archive. Move some notes or tasks to another workspace, then try again.',
            );
          checksum = crc32(chunk, checksum);
        }
      }
      signal.throwIfAborted();
      lease.assertHeld();
      const modified = new Date();
      let reading: Promise<unknown> | undefined;
      let readFailure: ArchiveBackendUnconfirmedError | undefined;
      function trackRead<T>(read: Promise<T>): Promise<T> {
        const work = read
          .catch((error: unknown) => {
            if (error instanceof ArchiveBackendUnconfirmedError)
              readFailure = error;
            throw error;
          })
          .finally(() => {
            reading = undefined;
          });
        reading = work;
        return work;
      }
      async function* content(): AsyncGenerator<ZipEntry> {
        signal.throwIfAborted();
        lease.assertHeld();
        yield { path: manifestPath, bytes: manifest, modified };
        if (notice !== null) yield { ...notice, modified };
        if (taskArchive) {
          yield {
            path: tasksPath,
            size,
            checksum,
            chunks: taskArchive.read(signal),
            modified,
          };
          await taskArchive.close();
        }
        yield* plannedEntries(
          exportReader(
            attachments,
            actor,
            workspaceId,
            lease,
            signal,
            trackRead,
          ),
          files,
        );
      }
      return {
        workspace,
        length: archiveLength(entries) + size,
        part: part?.number ?? null,
        checkedPart,
        next,
        missingPictures: missing.length,
        unchecked,
        content,
        close: async () => {
          await reading?.catch(() => undefined);
          await taskArchive?.close();
          if (readFailure) throw readFailure;
        },
      };
    } catch (error) {
      await taskArchive?.close().catch((failure: unknown) => {
        if (failure instanceof ArchiveBackendUnconfirmedError) throw failure;
      });
      throw error;
    }
  }

  async function reserveExport(request: FastifyRequest, reply: FastifyReply) {
    refuseCrossSite(request);
    const actor = requireActor(request).actor;
    const client = new AbortController();
    const disconnect = () =>
      client.abort(new RequestTimeoutError('The export connection closed.'));
    reply.raw.once('close', disconnect);
    if (reply.raw.destroyed || reply.raw.closed) disconnect();
    try {
      const lease = await reserveArchiveJob(
        jobs,
        reply,
        actor.accountId,
        0,
        taskArchiveRecoveryMs,
      );
      try {
        const signal = AbortSignal.any([client.signal, lease.signal]);
        const plan = await planRequest(request, actor, lease, signal);
        return {
          lease,
          plan,
          disconnect,
          isClientGone: () => client.signal.aborted,
        };
      } catch (error) {
        await release(lease, error);
        throw error;
      }
    } finally {
      reply.raw.off('close', disconnect);
    }
  }

  return {
    exportNote: async (request): Promise<HandlerResult> => {
      const actor = requireActor(request).actor;
      const workspaceId = readText(request.params, 'workspaceId');
      const fileId = readText(request.params, 'fileId');
      const found = unwrapDomain(
        await readFile(store, actor, workspaceId, fileId),
      );
      const text = found.head?.text;
      if (found.file.kind !== 'note' || typeof text !== 'string')
        throw new NotFoundError('This file holds no Markdown to export.');
      return {
        status: 200,
        mediaType: markdownMediaType,
        body: Buffer.from(text, 'utf8'),
        headers: [
          [
            'content-disposition',
            exportDisposition({
              path: found.file.path,
              mediaType: markdownMediaType,
              fallback: 'note.md',
            }),
          ],
        ],
      };
    },

    inspectWorkspaceExport: async (request, reply): Promise<HandlerResult> => {
      const { lease, plan } = await reserveExport(request, reply);
      // The download of a checked part does not look again, so the check tells
      // that nobody looked. The download tells what is missing.
      recordLook(createServerLogger(request.log), {
        ...plan,
        missingPictures: 0,
      });
      await closeAndRelease(plan.close, lease);
      return {
        ...noContent(200),
        headers: archiveHeaders(plan),
      };
    },

    exportWorkspace: async (request, reply): Promise<HandlerResult> => {
      const { lease, plan, disconnect, isClientGone } = await reserveExport(
        request,
        reply,
      );
      const log = createServerLogger(request.log);
      const recordStop = exportStopRecorder(log, isClientGone);
      recordLook(log, plan);
      // Fastify destroys the HTTP response if the archive stream fails after headers.
      const { signal } = lease;
      const body = new PassThrough();
      const disconnected = addAbortListener(signal, () => {
        if (reply.raw.headersSent) reply.raw.destroy();
      });
      let cleanup: Promise<void> | undefined;
      const finishExport = () =>
        (cleanup ??= closeAndRelease(plan.close, lease));
      function disconnectExport(): Promise<void | undefined> {
        disconnected[Symbol.dispose]();
        disconnect();
        body.destroy();
        return finishExport().catch(() => undefined);
      }
      reply.raw.once('close', () => void disconnectExport());
      if (reply.raw.destroyed || reply.raw.closed) await disconnectExport();
      else {
        try {
          lease.assertHeld();
        } catch (error) {
          await disconnectExport();
          throw error;
        }
        addAbortSignal(signal, body);
        // A client can count the exact response length without waiting for the
        // socket to close. Keep the ZIP end record until the slot is released.
        void pipeline(
          zipArchive(recordedEntries(plan.content(), recordStop), () =>
            finishExport().catch((error: unknown) => {
              recordStop(error);
              throw error;
            }),
          ),
          body,
          { signal },
        ).catch(() => {
          if (signal.aborted) recordStop(signal.reason);
        });
      }
      return {
        status: 200,
        mediaType: archiveMediaType,
        body,
        headers: archiveHeaders({
          ...plan,
          checkedPart: null,
          missingPictures: 0,
        }),
      };
    },
  };
}
