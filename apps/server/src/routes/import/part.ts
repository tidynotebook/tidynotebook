import { finished, PassThrough } from 'node:stream';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { authorize, importPartSize, maxImportParts } from '@tidynotebook/core';
import {
  type AttachmentStore,
  BodyLengthError,
  importKey,
  WorkspaceUnavailableError,
} from '@tidynotebook/storage-server';
import { mebibyte } from '../../config.ts';
import { watchBodyIdle } from '../../plugins/body-idle-timeout.ts';
import {
  ForbiddenError,
  NotFoundError,
  PayloadTooLargeError,
  RequestContractError,
  RequestTimeoutError,
} from '../../plugins/problem.ts';
import type { HandlerResult } from '../../plugins/register.ts';
import { readText } from '../files.ts';
import { noImport, withImportStorage } from './failures.ts';
import { type ImportService, readCount, writer } from './intake.ts';
import {
  accountPartSends,
  countPartSend,
  importPartSends,
} from './part-sends.ts';
import { checkStoreRoom } from './room.ts';

/** The length that a request states for its body, or `null`. */
function statedLength(request: FastifyRequest): number | null {
  const stated = Number(request.headers['content-length']);
  return Number.isSafeInteger(stated) && stated >= 0 ? stated : null;
}

/** How often a part that streams in checks that its workspace still exists. */
const importAccessRecheckMs = 5_000;

function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error('The part was stopped.');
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

/** The length that a part states, under the bounds of the installation. */
function readPartLength(
  request: FastifyRequest,
  partNumber: number,
  importPartBytes: number,
): number {
  const stated = statedLength(request);
  if (stated === null || stated === 0)
    throw new RequestContractError('headers', [
      {
        path: '/content-length',
        message: 'A part states the length of its bytes.',
      },
    ]);
  if (stated > importPartBytes)
    throw new PayloadTooLargeError(
      `A part of an import holds ${String(importPartBytes / mebibyte)} MiB at the most.`,
    );
  if (partNumber > maxImportParts)
    throw new RequestContractError('params', [
      {
        path: '/partNumber',
        message: `An import has ${String(maxImportParts)} parts at the most.`,
      },
    ]);
  return stated;
}

/**
 * Refuses a part that does not hold the bytes of its place in the archive
 * that the start declared. No part lies past that archive.
 */
function checkPartPlace(
  declared: number,
  partNumber: number,
  stated: number,
): void {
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
}

/** Checks the access again while a body streams, and signals its loss. */
function watchAccess(assertOpen: () => Promise<void>): {
  readonly signal: AbortSignal;
  readonly stop: () => void;
} {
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
  return {
    signal: lost.signal,
    stop: () => {
      clearInterval(watcher);
    },
  };
}

export async function sendImportPart(
  { store, attachments, limits, attempts }: ImportService,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<HandlerResult> {
  const { actor, workspaceId } = writer(request);
  const importId = readText(request.params, 'importId');
  const partNumber = readCount(request.params, 'partNumber');
  const stated = readPartLength(request, partNumber, limits.importPartBytes);
  const key = importKey(workspaceId, actor.accountId, importId);
  const setHeader = (name: string, value: string) => {
    reply.header(name, value);
  };
  await countPartSend(attempts, setHeader, actor.accountId, accountPartSends);
  // Order the check with retirement and workspace deletion. The sender's
  // stream stays outside the workspace write lock.
  const assertOpen = (recordActivity = false) =>
    store.transact(actor, workspaceId, async (tx) => {
      const imports = tx.archiveImports();
      const { upload, result } = await imports.status(importId);
      if (upload?.closed || result) throw noImport();
      const role = await tx.role();
      if (!role || !authorize(actor, workspaceId, role, 'write').ok)
        throw new ForbiddenError();
      if (recordActivity) await imports.recordPartActivity(importId);
    });
  await assertOpen();
  const declared = await withImportStorage(() =>
    attachments.objects.declaredSize(key),
  );
  if (declared === null) throw noImport();
  checkPartPlace(declared, partNumber, stated);
  await countPartSend(
    attempts,
    setHeader,
    `${actor.accountId}:${importId}`,
    importPartSends(declared),
  );
  await checkStoreRoom(attachments, stated);
  await assertOpen(true);
  const discardPart = () =>
    withImportStorage(() => attachments.objects.abortUpload(key)).catch(
      () => undefined,
    );
  // A workspace delete while the body streams stops the write.
  const access = watchAccess(assertOpen);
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
        access.signal,
      ),
    );
  } catch (error) {
    if (!access.signal.aborted) throw error;
    await discardPart();
    throw abortReason(access.signal);
  } finally {
    access.stop();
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
}
