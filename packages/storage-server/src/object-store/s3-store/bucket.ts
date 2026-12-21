import { S3Client } from '@aws-sdk/client-s3';
import { s3CallKind, type ObjectCallCounter } from '../calls.ts';
import { isObjectKey, isObjectPrefix } from '../keys.ts';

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

/** A logger of the client that writes nothing. */
const silentLogger = {
  debug: (): void => undefined,
  info: (): void => undefined,
  warn: (): void => undefined,
  error: (): void => undefined,
};

/** One bucket, and the client that signs and counts each call to it. */
export type S3Bucket = { readonly client: S3Client; readonly bucket: string };

export function checkedKey(key: string): string {
  if (!isObjectKey(key))
    throw new Error(
      'Tidy Notebook: the object key has a shape that no key has.',
    );
  return key;
}

export function checkedPrefix(prefix: string): string {
  if (!isObjectPrefix(prefix))
    throw new Error('Tidy Notebook: the object prefix has no shape of a key.');
  return prefix;
}

/**
 * Opens the client of one bucket.
 *
 * @param count told the kind of each call that the store makes (record
 *   0193). A call that is free tells nothing.
 */
export function openS3Bucket(
  settings: S3StoreSettings,
  timeouts: S3Timeouts,
  count: ObjectCallCounter,
): S3Bucket {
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
  return { client, bucket: settings.bucket };
}
