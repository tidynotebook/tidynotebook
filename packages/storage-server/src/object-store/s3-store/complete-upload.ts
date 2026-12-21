import { createHash } from 'node:crypto';
import {
  CompleteMultipartUploadCommand,
  HeadObjectCommand,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import type {
  StoredPart,
  UploadCompletion,
  UploadCompletionOptions,
} from '../port.ts';
import { checkedKey, type S3Bucket } from './bucket.ts';
import { isMissing } from './errors.ts';
import { markerOf, removeUploadMarker } from './upload-session.ts';

function multipartTag(parts: readonly StoredPart[]): string | null {
  const digest = createHash('md5');
  for (const part of parts) {
    const tag = part.tag.replace(/^"|"$/g, '');
    if (!/^[a-f\d]{32}$/i.test(tag)) return null;
    digest.update(Buffer.from(tag, 'hex'));
  }
  return `"${digest.digest('hex')}-${String(parts.length)}"`;
}

/** Joins the parts of one upload into its object. */
export async function completeUpload(
  s3: S3Bucket,
  key: string,
  parts: readonly StoredPart[],
  signal?: AbortSignal,
  completion?: UploadCompletionOptions,
): Promise<UploadCompletion> {
  const marker = await markerOf(s3, checkedKey(key), signal);
  signal?.throwIfAborted();
  const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
  const verifyExisting = async () => {
    // A request can finish at S3 after its client loses the response.
    try {
      const object = await s3.client.send(
        new HeadObjectCommand({ Bucket: s3.bucket, Key: key }),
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
  if (marker === null) return completion?.legacy ? 'missing' : verifyExisting();
  try {
    // The service joins exactly these writes of the parts. A part sent
    // again has another tag, which the service refuses.
    await s3.client.send(
      new CompleteMultipartUploadCommand({
        Bucket: s3.bucket,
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
  if (completion?.legacy) await removeUploadMarker(s3, key, signal);
  return 'completed';
}
