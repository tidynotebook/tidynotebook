import {
  ListMultipartUploadsCommand,
  type ListMultipartUploadsCommandOutput,
} from '@aws-sdk/client-s3';
import { importIntakeFromKey } from '../keys.ts';
import {
  archiveMultipartPageSize,
  type MultipartCursor,
  type MultipartSession,
  type ObjectStore,
} from '../port.ts';
import { checkedKey, type S3Bucket } from './bucket.ts';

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

/** The cursor that the service answered, which must be past `cursor`. */
function advancedCursor(
  page: ListMultipartUploadsCommandOutput,
  sessions: readonly MultipartSession[],
  cursor: MultipartCursor | null,
  key: string | undefined,
): MultipartCursor {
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
  return { keyMarker, uploadIdMarker };
}

/** The open multipart sessions of the archive imports, one page at a time. */
export function s3SessionListing(
  s3: S3Bucket,
): Required<Pick<ObjectStore, 'listArchiveMultipartPage'>> {
  return {
    async listArchiveMultipartPage(cursor, signal, key) {
      signal.throwIfAborted();
      // MinIO accepts an exact key or a bucket-wide listing, but a directory
      // prefix can return an empty page even when it contains uploads.
      const page = await s3.client.send(
        new ListMultipartUploadsCommand({
          Bucket: s3.bucket,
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
      return { sessions, next: advancedCursor(page, sessions, cursor, key) };
    },
  };
}
