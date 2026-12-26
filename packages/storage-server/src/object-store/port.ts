/**
 * The one port of every byte that outlives one request.
 *
 * A finished attachment, the staged bytes of an upload that a second request
 * finalizes, and the parts of an import all live behind this port, so any
 * server instance of an installation reads what another one wrote. Two
 * adapters implement it: `file-store.ts`, the directory of
 * `TIDYNOTEBOOK_STORAGE_ROOT`, and `s3-store.ts`, an S3 compatible store such as
 * Cloudflare R2, MinIO or AWS.
 *
 * A key is a relative path of lower case segments, built by `keys.ts` only.
 * The key of a finished attachment is the relative path that the file store
 * uses, so an installation moves between the two adapters by copying files.
 */
import type { Readable } from 'node:stream';
import type { FileHandle } from 'node:fs/promises';

/** One object of the store, its bytes and when it was last written. */
export type StoredObject = {
  readonly key: string;
  readonly size: number;
  readonly modifiedAt: Date;
};

/** One upload in parts that nobody completed or aborted yet. */
export type PendingUpload = {
  readonly key: string;
  readonly startedAt: Date;
};

/** The most multipart sessions in one archive recovery page. */
export const archiveMultipartPageSize = 32;

export type MultipartCursor = {
  readonly keyMarker: string;
  readonly uploadIdMarker: string | null;
  readonly clientOrder?: true;
};

export type MultipartSession = {
  readonly key: string;
  readonly sessionId: string;
};

/** One part of an upload that the store holds. */
export type StoredPart = {
  readonly partNumber: number;
  readonly size: number;
  /** The S3 entity tag or file-store digest that identifies the part bytes. */
  readonly tag: string;
};

/** What a completion of an upload did. */
export type UploadCompletion =
  /** The parts are one object at the key of the upload now. */
  | 'completed'
  /** No upload of the key is open. */
  | 'missing'
  /** A part is not the part that the caller checked: it was sent again. */
  | 'changed'
  /** The joined object does not match any recorded part list. */
  | 'corrupt';

export type UploadCompletionOptions = {
  readonly legacy?: boolean;
  readonly previousParts?: readonly (readonly StoredPart[])[];
};

/** Which adapter answers. */
export type ObjectStoreKind = 'filesystem' | 's3';

export type ObjectStore = {
  readonly kind: ObjectStoreKind;

  /**
   * Writes the whole object at `key` from a body of exactly `size` bytes.
   *
   * A body that ends early or runs long is refused, and the store keeps no
   * part of it. An object that is already there is replaced.
   */
  write(key: string, body: Readable, size: number): Promise<void>;

  /** A stream of the object, or `null` when the store holds none. */
  read(key: string, signal?: AbortSignal): Promise<Readable | null>;

  /** Opens an immutable local object for random reads. The caller closes it. */
  readonly openLocalArchive?: (
    key: string,
    signal?: AbortSignal,
  ) => Promise<FileHandle | null>;

  /** The bytes of the object, or `null` when the store holds none. */
  size(key: string, signal?: AbortSignal): Promise<number | null>;

  /** Copies an immutable source to a new key. A retry can leave an earlier copy in flight. */
  copy(
    from: string,
    to: string,
    signal?: AbortSignal,
  ): Promise<{
    readonly copied: boolean;
    readonly settled: boolean;
  }>;

  /**
   * Moves the object at `from` to `to`.
   *
   * When `to` already holds an object, that object stays and `from` goes,
   * because a key of a finished attachment names its digest. Answers whether
   * `to` holds an object afterwards.
   */
  promote(from: string, to: string): Promise<boolean>;

  /** Removes one object. An object that is not there needs no removal. */
  remove(key: string, signal?: AbortSignal): Promise<void>;

  /** Reclaims archive paths that were detached before an interrupted delete. */
  removeStaleArchiveTrash?(cutoff: Date, signal?: AbortSignal): Promise<number>;

  /** Removes every object whose key starts with `prefix`. */
  removePrefix(prefix: string): Promise<void>;

  /** Every object whose key starts with `prefix`, in no stated order. */
  list(prefix: string, signal?: AbortSignal): AsyncIterable<StoredObject>;

  /**
   * Starts an upload in parts that completes into the object at `key`, and
   * keeps `size`, the bytes that the whole object declares, with it.
   */
  startUpload(key: string, size: number): Promise<void>;

  /**
   * The declared size while the upload record exists, including after a join.
   */
  declaredSize(key: string): Promise<number | null>;

  /**
   * Writes one part of the upload of `key` from a body of exactly `size`
   * bytes. A part of the same number is replaced. Answers `false`, and reads
   * no byte of the body, when no upload of `key` is open.
   */
  writePart(
    key: string,
    partNumber: number,
    body: Readable,
    size: number,
    signal?: AbortSignal,
  ): Promise<boolean>;

  /** The parts of the open upload of `key`, or `null` when none is open. */
  listParts(
    key: string,
    signal?: AbortSignal,
  ): Promise<readonly StoredPart[] | null>;

  /**
   * Creates the immutable intake object at `key` from the recorded `parts`,
   * in part-number order. An existing object must match those parts before
   * it can be reused. The intake and upload marker keep their original keys
   * so older replicas can find them. The caller publishes and cleans up its
   * lease-generation copy separately from the shared intake.
   */
  completeUpload(
    key: string,
    parts: readonly StoredPart[],
    signal?: AbortSignal,
    options?: UploadCompletionOptions,
  ): Promise<UploadCompletion>;

  /** Removes the open upload of `key` and its parts, when there is one. */
  abortUpload(key: string, signal?: AbortSignal): Promise<void>;
  uploadSession(key: string, signal?: AbortSignal): Promise<string | null>;
  /** When the ID is unknown, aborts the pending session and removes its marker. */
  abortUploadSession(
    key: string,
    sessionId: string | null,
    signal?: AbortSignal,
  ): Promise<void>;
  removeUploadMarker(key: string, signal?: AbortSignal): Promise<void>;

  /** Every open upload whose key starts with `prefix`. */
  listUploads(
    prefix: string,
    signal?: AbortSignal,
  ): AsyncIterable<PendingUpload>;

  /** Lists at most one archive recovery page independently of the upload markers. */
  listArchiveMultipartPage?(
    cursor: MultipartCursor | null,
    signal: AbortSignal,
    key?: string,
  ): Promise<{
    readonly sessions: readonly MultipartSession[];
    readonly next: MultipartCursor | null;
  }>;

  /** The latest stored part activity, including parts sent by older replicas. */
  lastUploadActivity(key: string, signal?: AbortSignal): Promise<Date | null>;

  /** The newest modification time of the actual parts, or null when none exist. */
  lastUploadPartActivity(
    key: string,
    signal: AbortSignal,
  ): Promise<Date | null>;

  /**
   * Whether the store answers a read and takes a write now. The S3 store
   * writes a probe object at most once in a while, as `write-probe.ts`
   * states, and asks the bucket in between.
   */
  probe(): Promise<boolean>;

  /** Whether the store permits listing the bucket's open multipart uploads. */
  probeMultipartListing?(
    signal: AbortSignal,
  ): Promise<'ok' | 'denied' | 'unavailable'>;

  /**
   * The bytes that the store can still take, or `null` when the store states
   * no bound. The file store answers the free space of its volume, which
   * every other file of the server shares.
   */
  room(): Promise<number | null>;

  /** Closes the connections of the store, when it holds any. */
  close(): void;
};
