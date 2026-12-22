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
import type { ObjectCallCounter } from './calls.ts';
import type { ObjectStore } from './port.ts';
import {
  defaultS3Timeouts,
  openS3Bucket,
  type S3StoreSettings,
  type S3Timeouts,
} from './s3-store/bucket.ts';
import { s3Objects } from './s3-store/objects.ts';
import { s3Probes } from './s3-store/probes.ts';
import { s3SessionListing } from './s3-store/session-listing.ts';
import { s3Uploads } from './s3-store/uploads.ts';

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
  const s3 = openS3Bucket(settings, timeouts, count);

  return {
    kind: 's3',
    ...s3Objects(s3),
    ...s3Uploads(s3),
    ...s3SessionListing(s3),
    ...s3Probes(s3),

    room() {
      return Promise.resolve(null);
    },

    close() {
      s3.client.destroy();
    },
  };
}
