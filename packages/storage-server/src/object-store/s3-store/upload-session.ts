import { addAbortSignal, Readable } from 'node:stream';
import {
  AbortMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListPartsCommand,
  type Part,
} from '@aws-sdk/client-s3';
import { uploadMarkerSuffix } from '../keys.ts';
import type { StoredPart } from '../port.ts';
import { checkedKey, type S3Bucket } from './bucket.ts';
import { isMissing, UnconfirmedMultipartAbort } from './errors.ts';

/** The marker of the open upload of `key`, or `null`. */
export async function markerOf(
  s3: S3Bucket,
  key: string,
  signal?: AbortSignal,
): Promise<{ readonly uploadId: string; readonly size: number } | null> {
  let text: string;
  try {
    const answer = await s3.client.send(
      new GetObjectCommand({
        Bucket: s3.bucket,
        Key: `${key}${uploadMarkerSuffix}`,
      }),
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
export async function uploadIdOf(
  s3: S3Bucket,
  key: string,
  signal?: AbortSignal,
): Promise<string | null> {
  return (await markerOf(s3, key, signal))?.uploadId ?? null;
}
export async function abortSession(
  s3: S3Bucket,
  key: string,
  uploadId: string,
  signal?: AbortSignal,
): Promise<void> {
  const input = { Bucket: s3.bucket, Key: key, UploadId: uploadId };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    signal?.throwIfAborted();
    try {
      await s3.client.send(
        new AbortMultipartUploadCommand(input),
        signal && { abortSignal: signal },
      );
      signal?.throwIfAborted();
      // A part already in flight can survive an acknowledged abort.
      const remaining = await s3.client.send(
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
export async function removeUploadMarker(
  s3: S3Bucket,
  key: string,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  await s3.client.send(
    new DeleteObjectCommand({
      Bucket: s3.bucket,
      Key: `${checkedKey(key)}${uploadMarkerSuffix}`,
    }),
    signal && { abortSignal: signal },
  );
}
export async function* uploadParts(
  s3: S3Bucket,
  key: string,
  uploadId: string,
  signal?: AbortSignal,
): AsyncGenerator<Part> {
  let marker: string | undefined;
  for (;;) {
    const page = await s3.client.send(
      new ListPartsCommand({
        Bucket: s3.bucket,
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
export async function partsOf(
  s3: S3Bucket,
  key: string,
  uploadId: string,
  signal?: AbortSignal,
): Promise<readonly StoredPart[]> {
  const parts: StoredPart[] = [];
  for await (const part of uploadParts(s3, key, uploadId, signal))
    if (part.PartNumber !== undefined && part.ETag !== undefined)
      parts.push({
        partNumber: part.PartNumber,
        size: part.Size ?? 0,
        tag: part.ETag,
      });
  return parts.sort((a, b) => a.partNumber - b.partNumber);
}
