/**
 * The object store on an S3 compatible service (record 0192).
 *
 * Cloudflare R2, MinIO and AWS all speak this API, and the endpoint names
 * which one answers. The server streams every object itself, so no presigned
 * address leaves it and a revoked published link closes at once (record
 * 0030). An upload in parts is a multipart upload of the service, so any
 * server instance can send the next part.
 *
 * The client sends a checksum only where the API requires one. A service of
 * the S3 API that is not AWS often refuses the newer checksum headers.
 *
 * Each open upload has a marker object, `<key>.upload`, that holds the
 * identifier of the multipart upload on its first line and the declared size
 * on its second. A part finds its upload with one read of
 * the marker, and the daily cleanup finds a stale upload with a listing of
 * objects, which every service answers for a prefix. Archive cleanup also
 * lists sessions directly to recover uploads that lost their markers.
 *
 * Each call that the client sends passes one step of its middleware, which
 * tells the counter of record 0193 whether the call is a write or a read
 * (`calls.ts`), so no call of this file can go uncounted.
 */
import { Buffer } from 'node:buffer';
import { addAbortSignal, Readable } from 'node:stream';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
  type Part,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'node:crypto';
import { s3CallKind, type ObjectCallCounter } from './calls.ts';
import { exactLength } from './exact-length.ts';
import {
  importIntakeFromKey,
  isObjectKey,
  isObjectPrefix,
  probeKey,
  uploadMarkerSuffix,
} from './keys.ts';
import {
  createWriteProbe,
  failedWriteCheckMs,
  writeCheckMs,
} from './write-probe.ts';
import { archiveMultipartPageSize } from './port.ts';
import type {
  MultipartCursor,
  MultipartSession,
  ObjectStore,
  PendingUpload,
  StoredObject,
  StoredPart,
} from './port.ts';

/**
 * How long a call to the service may wait.
 *
 * A finalize calls the store while it holds the lock of its workspace, so a
 * call that never answers must end. `connectionMs` bounds the connection,
 * and `idleMs` bounds a gap with no byte in either direction, which ends a
 * call that hangs and still lets a large object stream for as long as it
 * keeps moving. The idle bound is longer than the idle bound of an upload
 * body, so a part that a slow sender feeds ends at the route first.
 */
export type S3Timeouts = {
  readonly connectionMs: number;
  readonly idleMs: number;
};

/** The timeouts of a deployment. */
export const defaultS3Timeouts: S3Timeouts = {
  connectionMs: 5_000,
  idleMs: 30_000,
};

/**
 * The most connections to the service at once.
 *
 * Every image that a reader opens streams through one connection while it
 * lasts. The client of the SDK allows 50, which a few published pages with
 * many images reach, so the pool is larger.
 */
const maxConnections = 256;

/** Where the store is and the key pair that signs each call. */
export type S3StoreSettings = {
  readonly bucket: string;
  readonly region: string;
  /** The address of the service, or `null` for AWS itself. */
  readonly endpoint: string | null;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
};

/** The most keys that one call of DeleteObjects takes. */
const deleteBatch = 1000;

function multipartOrder(
  left: MultipartSession,
  right: MultipartSession,
): number {
  if (left.key !== right.key) return left.key < right.key ? -1 : 1;
  if (left.sessionId === right.sessionId) return 0;
  return left.sessionId < right.sessionId ? -1 : 1;
}

function localMultipartPage(
  sessions: Iterable<MultipartSession>,
  cursor: MultipartCursor | null,
) {
  const after =
    cursor === null
      ? undefined
      : {
          key: cursor.keyMarker,
          sessionId: cursor.uploadIdMarker ?? '',
        };
  const sorted: MultipartSession[] = [];
  for (const session of sessions) {
    if (after && multipartOrder(session, after) <= 0) continue;
    const last = sorted.at(-1);
    if (
      last &&
      sorted.length > archiveMultipartPageSize &&
      multipartOrder(session, last) >= 0
    )
      continue;
    const index = sorted.findIndex((item) => multipartOrder(session, item) < 0);
    if (index >= 0) sorted.splice(index, 0, session);
    else if (sorted.length <= archiveMultipartPageSize) sorted.push(session);
    if (sorted.length > archiveMultipartPageSize + 1) sorted.pop();
  }
  if (sorted.length <= archiveMultipartPageSize)
    return { sessions: sorted, next: null };
  sorted.pop();
  const last = sorted.at(-1);
  if (!last) throw new Error('The multipart page has no last session.');
  return {
    sessions: sorted,
    next: {
      keyMarker: last.key,
      uploadIdMarker: last.sessionId,
      clientOrder: true as const,
    },
  };
}

/** A logger of the client that writes nothing. */
const silentLogger = {
  debug: (): void => undefined,
  info: (): void => undefined,
  warn: (): void => undefined,
  error: (): void => undefined,
};

/** The suffix of the marker of an open upload. */

function multipartTag(parts: readonly StoredPart[]): string | null {
  const digest = createHash('md5');
  for (const part of parts) {
    const tag = part.tag.replace(/^"|"$/g, '');
    if (!/^[a-f\d]{32}$/i.test(tag)) return null;
    digest.update(Buffer.from(tag, 'hex'));
  }
  return `"${digest.digest('hex')}-${String(parts.length)}"`;
}

/**
 * A body checked against its stated length, and the signal that stops the
 * call that sends it.
 *
 * The HTTP client of the SDK writes a body to the socket and waits for the
 * answer. A body that fails half way leaves that request open until the
 * service gives up, so the failure aborts the call, and the call answers the
 * failure of the body.
 */
function guardedBody(
  body: Readable,
  size: number,
): {
  readonly checked: Readable;
  readonly signal: AbortSignal;
  readonly failure: () => unknown;
} {
  const controller = new AbortController();
  let failure: unknown = null;
  const checked = exactLength(body, size);
  checked.once('error', (error) => {
    failure = error;
    controller.abort();
  });
  return { checked, signal: controller.signal, failure: () => failure };
}

/** Whether the service answered that the object or the upload is not there. */
function isMissing(error: unknown): boolean {
  return (
    error instanceof S3ServiceException &&
    error.$metadata.httpStatusCode === 404
  );
}

const temporaryObjectCodes = new Set([
  'EAGAIN',
  'EBUSY',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'EINTR',
  'ENETUNREACH',
  'EPIPE',
  'ESTALE',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ERR_STREAM_PREMATURE_CLOSE',
]);

const temporaryS3Names = new Set([
  'RequestTimeout',
  'RequestTimeoutException',
  'SlowDown',
  'Throttling',
  'ThrottlingException',
  'TooManyRequestsException',
  'RequestLimitExceeded',
  'BandwidthLimitExceeded',
  'InternalError',
  'InternalFailure',
  'ServiceUnavailable',
  'ServiceUnavailableException',
]);

class UnconfirmedMultipartAbort extends Error {}

export function isTemporaryObjectError(error: unknown): boolean {
  if (error instanceof UnconfirmedMultipartAbort) return true;
  if (error instanceof S3ServiceException) {
    const status = error.$metadata.httpStatusCode ?? 0;
    return (
      error.$retryable !== undefined ||
      temporaryS3Names.has(error.name) ||
      status === 408 ||
      status === 429 ||
      status >= 500
    );
  }
  return (
    error instanceof Error &&
    (error.name === 'TimeoutError' ||
      ('code' in error &&
        typeof error.code === 'string' &&
        temporaryObjectCodes.has(error.code)))
  );
}

function checkedKey(key: string): string {
  if (!isObjectKey(key))
    throw new Error(
      'Tidy Notebook: the object key has a shape that no key has.',
    );
  return key;
}

function checkedPrefix(prefix: string): string {
  if (!isObjectPrefix(prefix))
    throw new Error('Tidy Notebook: the object prefix has no shape of a key.');
  return prefix;
}

/**
 * Opens the object store on one bucket of an S3 compatible service.
 *
 * @param count told the kind of each call that the store makes (record
 *   0193). A call that is free tells nothing.
 */
export function openS3ObjectStore(
  settings: S3StoreSettings,
  timeouts: S3Timeouts = defaultS3Timeouts,
  count: ObjectCallCounter = () => undefined,
): ObjectStore {
  const client = new S3Client({
    region: settings.region,
    ...(settings.endpoint === null
      ? {}
      : { endpoint: settings.endpoint, forcePathStyle: true }),
    credentials: {
      accessKeyId: settings.accessKeyId,
      secretAccessKey: settings.secretAccessKey,
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    // The client writes a warning of its own to the console when a body
    // stops, which a stopped part does on purpose. The answer of the route
    // already states that failure, and the server logs through its one
    // module (record 0020), so the client logs nothing.
    logger: silentLogger,
    requestHandler: {
      connectionTimeout: timeouts.connectionMs,
      socketTimeout: timeouts.idleMs,
      httpAgent: { keepAlive: true, maxSockets: maxConnections },
      httpsAgent: { keepAlive: true, maxSockets: maxConnections },
    },
  });
  client.middlewareStack.add(
    (next, context) => (args) => {
      const kind = s3CallKind(context.commandName);
      if (kind !== null) count(kind);
      return next(args);
    },
    { step: 'initialize', name: 'tidynotebookCountCalls' },
  );
  const Bucket = settings.bucket;
  let multipartCheck:
    | {
        readonly result: 'ok' | 'denied';
        readonly until: number;
      }
    | undefined;
  let checkingMultipart: Promise<'ok' | 'denied' | 'unavailable'> | undefined;
  async function checkMultipartListing(signal: AbortSignal) {
    try {
      await client.send(
        new ListMultipartUploadsCommand({ Bucket, MaxUploads: 1 }),
        { abortSignal: signal },
      );
      multipartCheck = {
        result: 'ok',
        until: performance.now() + writeCheckMs,
      };
      return 'ok';
    } catch (error) {
      if (
        !(error instanceof S3ServiceException) ||
        error.$metadata.httpStatusCode !== 403
      )
        return 'unavailable';
      multipartCheck = {
        result: 'denied',
        until: performance.now() + failedWriteCheckMs,
      };
      return 'denied';
    }
  }
  // One probe key for each process, so a probe object that a stop left
  // behind is one small object at most.
  const probeObject = probeKey(randomUUID());
  const probe = createWriteProbe({
    head: async () => {
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
        return true;
      } catch {
        return false;
      }
    },
    writeReadRemove: async () => {
      const mark = randomUUID();
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: probeObject,
          Body: mark,
          ContentLength: Buffer.byteLength(mark),
        }),
      );
      const read = await client.send(
        new GetObjectCommand({ Bucket, Key: probeObject }),
      );
      const text = (await read.Body?.transformToString()) ?? '';
      await client.send(new DeleteObjectCommand({ Bucket, Key: probeObject }));
      if (text !== mark)
        throw new Error(
          'Tidy Notebook: the probe object read back other bytes.',
        );
    },
    now: Date.now,
  });

  /** The marker of the open upload of `key`, or `null`. */
  async function markerOf(
    key: string,
    signal?: AbortSignal,
  ): Promise<{ readonly uploadId: string; readonly size: number } | null> {
    let text: string;
    try {
      const answer = await client.send(
        new GetObjectCommand({ Bucket, Key: `${key}${uploadMarkerSuffix}` }),
        signal && { abortSignal: signal },
      );
      if (signal && answer.Body instanceof Readable)
        addAbortSignal(signal, answer.Body);
      text = (await answer.Body?.transformToString()) ?? '';
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    const [uploadId = '', size = ''] = text.split('\n');
    if (uploadId === '' || !/^[0-9]{1,16}$/.test(size))
      throw new Error('Tidy Notebook: the marker of an upload has no shape.');
    return { uploadId, size: Number(size) };
  }

  /** The identifier of the open upload of `key`, from its marker, or `null`. */
  async function uploadIdOf(
    key: string,
    signal?: AbortSignal,
  ): Promise<string | null> {
    return (await markerOf(key, signal))?.uploadId ?? null;
  }

  async function abortSession(
    key: string,
    uploadId: string,
    signal?: AbortSignal,
  ): Promise<void> {
    const input = { Bucket, Key: key, UploadId: uploadId };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      signal?.throwIfAborted();
      try {
        await client.send(
          new AbortMultipartUploadCommand(input),
          signal && { abortSignal: signal },
        );
        signal?.throwIfAborted();
        // A part already in flight can survive an acknowledged abort.
        const remaining = await client.send(
          new ListPartsCommand({ ...input, MaxParts: 1 }),
          signal && { abortSignal: signal },
        );
        if (!remaining.IsTruncated && !remaining.Parts?.length) return;
      } catch (error) {
        if (isMissing(error)) return;
        throw error;
      }
    }
    throw new UnconfirmedMultipartAbort(
      'The object store still holds parts of the aborted upload.',
    );
  }

  async function removeUploadMarker(
    key: string,
    signal?: AbortSignal,
  ): Promise<void> {
    signal?.throwIfAborted();
    await client.send(
      new DeleteObjectCommand({
        Bucket,
        Key: `${checkedKey(key)}${uploadMarkerSuffix}`,
      }),
      signal && { abortSignal: signal },
    );
  }

  async function* uploadParts(
    key: string,
    uploadId: string,
    signal?: AbortSignal,
  ): AsyncGenerator<Part> {
    let marker: string | undefined;
    for (;;) {
      const page = await client.send(
        new ListPartsCommand({
          Bucket,
          Key: key,
          UploadId: uploadId,
          PartNumberMarker: marker,
        }),
        signal && { abortSignal: signal },
      );
      yield* page.Parts ?? [];
      if (page.IsTruncated !== true) return;
      marker = page.NextPartNumberMarker;
    }
  }

  /** Every part of one open upload, with the tag that completes it. */
  async function partsOf(
    key: string,
    uploadId: string,
    signal?: AbortSignal,
  ): Promise<readonly StoredPart[]> {
    const parts: StoredPart[] = [];
    for await (const part of uploadParts(key, uploadId, signal))
      if (part.PartNumber !== undefined && part.ETag !== undefined)
        parts.push({
          partNumber: part.PartNumber,
          size: part.Size ?? 0,
          tag: part.ETag,
        });
    return parts.sort((a, b) => a.partNumber - b.partNumber);
  }

  async function* objectsUnder(
    prefix: string,
    signal?: AbortSignal,
  ): AsyncGenerator<StoredObject> {
    let token: string | undefined;
    for (;;) {
      signal?.throwIfAborted();
      const page = await client.send(
        new ListObjectsV2Command({
          Bucket,
          Prefix: prefix,
          ContinuationToken: token,
        }),
        signal && { abortSignal: signal },
      );
      for (const item of page.Contents ?? [])
        if (item.Key !== undefined)
          yield { key: item.Key, modifiedAt: item.LastModified ?? new Date(0) };
      if (page.IsTruncated !== true || page.NextContinuationToken === undefined)
        return;
      token = page.NextContinuationToken;
    }
  }

  async function removeKeys(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return;
    const answer = await client.send(
      new DeleteObjectsCommand({
        Bucket,
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
      }),
    );
    if ((answer.Errors ?? []).length > 0)
      throw new Error(
        'Tidy Notebook: the object store kept objects to remove.',
      );
  }

  async function sizeOf(
    key: string,
    signal?: AbortSignal,
  ): Promise<number | null> {
    try {
      const head = await client.send(
        new HeadObjectCommand({ Bucket, Key: checkedKey(key) }),
        signal && { abortSignal: signal },
      );
      return head.ContentLength ?? 0;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async function copy(
    from: string,
    to: string,
    signal?: AbortSignal,
  ): ReturnType<ObjectStore['copy']> {
    try {
      const result = await client.send(
        new CopyObjectCommand({
          Bucket,
          Key: checkedKey(to),
          CopySource: `${Bucket}/${checkedKey(from)}`,
        }),
        signal && { abortSignal: signal },
      );
      return { copied: true, settled: result.$metadata.attempts === 1 };
    } catch (error) {
      if (error instanceof S3ServiceException && isMissing(error))
        return { copied: false, settled: error.$metadata.attempts === 1 };
      throw error;
    }
  }

  async function lastUploadPartActivity(
    key: string,
    signal?: AbortSignal,
  ): Promise<Date | null> {
    const uploadId = await uploadIdOf(checkedKey(key), signal);
    if (uploadId === null) return null;
    let latest: Date | null = null;
    try {
      for await (const { LastModified } of uploadParts(key, uploadId, signal)) {
        if (LastModified === undefined)
          throw new Error('An upload part has no modification time.');
        if (latest === null || LastModified > latest) latest = LastModified;
      }
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    return latest;
  }

  return {
    kind: 's3',

    async write(key, body, size) {
      const guarded = guardedBody(body, size);
      try {
        await client.send(
          new PutObjectCommand({
            Bucket,
            Key: checkedKey(key),
            Body: guarded.checked,
            ContentLength: size,
          }),
          { abortSignal: guarded.signal },
        );
      } catch (error) {
        throw guarded.failure() ?? error;
      }
    },

    async read(key, signal) {
      try {
        const answer = await client.send(
          new GetObjectCommand({ Bucket, Key: checkedKey(key) }),
          signal && { abortSignal: signal },
        );
        const body = answer.Body;
        if (body instanceof Readable) return body;
        throw new Error('Tidy Notebook: the object store answered no stream.');
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    size: sizeOf,

    copy,

    async promote(from, to) {
      checkedKey(from);
      if ((await sizeOf(to)) === null && !(await copy(from, to)).copied)
        return false;
      await client.send(new DeleteObjectCommand({ Bucket, Key: from }));
      return true;
    },

    async remove(key, signal) {
      signal?.throwIfAborted();
      await client.send(
        new DeleteObjectCommand({ Bucket, Key: checkedKey(key) }),
        signal && { abortSignal: signal },
      );
    },

    async removePrefix(prefix) {
      let batch: string[] = [];
      for await (const item of objectsUnder(checkedPrefix(prefix))) {
        batch.push(item.key);
        if (batch.length === deleteBatch) {
          await removeKeys(batch);
          batch = [];
        }
      }
      await removeKeys(batch);
    },

    list(prefix, signal) {
      return objectsUnder(checkedPrefix(prefix), signal);
    },

    async declaredSize(key) {
      return (await markerOf(checkedKey(key)))?.size ?? null;
    },

    async startUpload(key, size) {
      const created = await client.send(
        new CreateMultipartUploadCommand({ Bucket, Key: checkedKey(key) }),
      );
      const identifier = created.UploadId;
      if (identifier === undefined || identifier === '')
        throw new Error('Tidy Notebook: the object store started no upload.');
      const marker = `${identifier}\n${String(size)}`;
      try {
        await client.send(
          new PutObjectCommand({
            Bucket,
            Key: `${key}${uploadMarkerSuffix}`,
            Body: marker,
            ContentLength: Buffer.byteLength(marker),
          }),
        );
      } catch (error) {
        // An upload with no marker is one that nothing finds again, so it
        // goes at once.
        await client
          .send(
            new AbortMultipartUploadCommand({
              Bucket,
              Key: key,
              UploadId: identifier,
            }),
          )
          .catch(() => undefined);
        throw error;
      }
    },

    async writePart(key, partNumber, body, size, deadline) {
      const guarded = guardedBody(body, size);
      const signal =
        deadline === undefined
          ? guarded.signal
          : AbortSignal.any([guarded.signal, deadline]);
      try {
        signal.throwIfAborted();
        const uploadId = await uploadIdOf(checkedKey(key), signal);
        if (uploadId === null) {
          guarded.checked.destroy();
          return false;
        }
        await client.send(
          new UploadPartCommand({
            Bucket,
            Key: key,
            UploadId: uploadId,
            PartNumber: partNumber,
            Body: guarded.checked,
            ContentLength: size,
          }),
          { abortSignal: signal },
        );
        return true;
      } catch (error) {
        const failure = guarded.failure();
        if (failure !== null) throw failure;
        deadline?.throwIfAborted();
        // The service removed the upload itself, for example by a rule of
        // its own for an upload that waits too long.
        if (isMissing(error)) return false;
        throw error;
      }
    },

    async listParts(key, signal) {
      const uploadId = await uploadIdOf(checkedKey(key), signal);
      if (uploadId === null) return null;
      try {
        return await partsOf(key, uploadId, signal);
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    async completeUpload(key, parts, signal, completion) {
      const marker = await markerOf(checkedKey(key), signal);
      signal?.throwIfAborted();
      const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
      const verifyExisting = async () => {
        // A request can finish at S3 after its client loses the response.
        try {
          const object = await client.send(
            new HeadObjectCommand({ Bucket, Key: key }),
            signal && { abortSignal: signal },
          );
          const matches = [ordered, ...(completion?.previousParts ?? [])].some(
            (expected) => {
              const tag = multipartTag(expected);
              return (
                tag !== null &&
                object.ETag === tag &&
                object.ContentLength ===
                  expected.reduce((sum, part) => sum + part.size, 0)
              );
            },
          );
          return matches ? ('completed' as const) : ('corrupt' as const);
        } catch (error) {
          if (isMissing(error)) return 'missing' as const;
          throw error;
        }
      };
      if (marker === null)
        return completion?.legacy ? 'missing' : verifyExisting();
      try {
        // The service joins exactly these writes of the parts. A part sent
        // again has another tag, which the service refuses.
        await client.send(
          new CompleteMultipartUploadCommand({
            Bucket,
            Key: key,
            UploadId: marker.uploadId,
            ...(completion?.legacy ? {} : { IfNoneMatch: '*' }),
            MultipartUpload: {
              Parts: ordered.map((part) => ({
                PartNumber: part.partNumber,
                ETag: part.tag,
              })),
            },
          }),
          signal && { abortSignal: signal },
        );
      } catch (error) {
        signal?.throwIfAborted();
        const replaced =
          error instanceof S3ServiceException && error.name === 'InvalidPart';
        if (completion?.legacy) {
          if (replaced) return 'changed';
          if (isMissing(error)) return 'missing';
          throw error;
        }
        if (
          !replaced &&
          !isMissing(error) &&
          !(
            error instanceof S3ServiceException &&
            error.name === 'PreconditionFailed'
          )
        )
          throw error;
        const existing = await verifyExisting();
        return replaced && existing === 'missing' ? 'changed' : existing;
      }
      signal?.throwIfAborted();
      if (completion?.legacy) await removeUploadMarker(key, signal);
      return 'completed';
    },

    async abortUpload(key, signal) {
      signal?.throwIfAborted();
      const uploadId = await uploadIdOf(checkedKey(key), signal);
      if (uploadId !== null) await abortSession(key, uploadId, signal);
      await removeUploadMarker(key, signal);
    },

    uploadSession: (key, signal) => uploadIdOf(checkedKey(key), signal),

    async abortUploadSession(key, sessionId, signal) {
      checkedKey(key);
      signal?.throwIfAborted();
      const uploadId = sessionId ?? (await uploadIdOf(key, signal));
      if (uploadId !== null) await abortSession(key, uploadId, signal);
      if (sessionId === null) await removeUploadMarker(key, signal);
    },

    removeUploadMarker,

    async listArchiveMultipartPage(cursor, signal, key) {
      signal.throwIfAborted();
      // MinIO accepts an exact key or a bucket-wide listing, but a directory
      // prefix can return an empty page even when it contains uploads.
      const page = await client.send(
        new ListMultipartUploadsCommand({
          Bucket,
          Prefix: key === undefined ? undefined : checkedKey(key),
          KeyMarker: cursor?.clientOrder ? undefined : cursor?.keyMarker,
          UploadIdMarker: cursor?.clientOrder
            ? undefined
            : (cursor?.uploadIdMarker ?? undefined),
          MaxUploads: archiveMultipartPageSize,
        }),
        { abortSignal: signal },
      );
      const uploads = page.Uploads ?? [];
      function* archiveSessions(limit: number): Iterable<MultipartSession> {
        for (const [index, upload] of uploads.entries()) {
          if (index >= limit) break;
          signal.throwIfAborted();
          if (
            upload.Key &&
            upload.UploadId &&
            (key === undefined
              ? importIntakeFromKey(upload.Key)
              : upload.Key === key)
          )
            yield { key: upload.Key, sessionId: upload.UploadId };
        }
      }
      // Bucket-wide MinIO listings can ignore both the requested limit and
      // the markers. Keep only one page in a stable order on those servers.
      if (
        cursor?.clientOrder ||
        (!page.IsTruncated && uploads.length > archiveMultipartPageSize)
      )
        return localMultipartPage(archiveSessions(Infinity), cursor);
      const sessions = [...archiveSessions(archiveMultipartPageSize)];
      const overflow = uploads.length > archiveMultipartPageSize;
      const last = uploads[archiveMultipartPageSize - 1];
      if (overflow && last?.Key && last.UploadId)
        return {
          sessions,
          next: { keyMarker: last.Key, uploadIdMarker: last.UploadId },
        };
      if (!page.IsTruncated) return { sessions, next: null };
      const keyMarker = page.NextKeyMarker || key;
      const uploadIdMarker =
        page.NextUploadIdMarker ||
        (key === undefined ? null : (sessions.at(-1)?.sessionId ?? null));
      if (
        !keyMarker ||
        (keyMarker === cursor?.keyMarker &&
          uploadIdMarker === cursor.uploadIdMarker)
      )
        throw new Error('The multipart listing did not advance.');
      return { sessions, next: { keyMarker, uploadIdMarker } };
    },

    async *listUploads(prefix, signal): AsyncGenerator<PendingUpload> {
      for await (const item of objectsUnder(checkedPrefix(prefix), signal))
        if (item.key.endsWith(uploadMarkerSuffix))
          yield {
            key: item.key.slice(0, -uploadMarkerSuffix.length),
            startedAt: item.modifiedAt,
          };
    },

    lastUploadActivity: lastUploadPartActivity,
    lastUploadPartActivity,

    probe,

    probeMultipartListing(signal) {
      if (multipartCheck && performance.now() < multipartCheck.until)
        return Promise.resolve(multipartCheck.result);
      checkingMultipart ??= checkMultipartListing(signal).finally(() => {
        checkingMultipart = undefined;
      });
      return checkingMultipart;
    },

    room() {
      return Promise.resolve(null);
    },

    close() {
      client.destroy();
    },
  };
}
