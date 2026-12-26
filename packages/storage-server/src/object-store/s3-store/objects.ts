import { Readable } from 'node:stream';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import type { ObjectStore, StoredObject } from '../port.ts';
import { checkedKey, checkedPrefix, type S3Bucket } from './bucket.ts';
import { IncompleteListError, isMissing, KeptObjectsError } from './errors.ts';
import { guardedBody } from './guarded-body.ts';

/** The most keys that one call of DeleteObjects takes. */
const deleteBatch = 1000;

export async function* objectsUnder(
  s3: S3Bucket,
  prefix: string,
  signal?: AbortSignal,
): AsyncGenerator<StoredObject> {
  let token: string | undefined;
  for (;;) {
    signal?.throwIfAborted();
    const page = await s3.client.send(
      new ListObjectsV2Command({
        Bucket: s3.bucket,
        Prefix: prefix,
        ContinuationToken: token,
      }),
      signal && { abortSignal: signal },
    );
    for (const item of page.Contents ?? [])
      if (item.Key !== undefined)
        yield {
          key: item.Key,
          size: item.Size ?? 0,
          modifiedAt: item.LastModified ?? new Date(0),
        };
    if (page.IsTruncated !== true) return;
    if (page.NextContinuationToken === undefined)
      throw new IncompleteListError();
    token = page.NextContinuationToken;
  }
}

async function removeKeys(
  s3: S3Bucket,
  keys: readonly string[],
): Promise<void> {
  if (keys.length === 0) return;
  const answer = await s3.client.send(
    new DeleteObjectsCommand({
      Bucket: s3.bucket,
      Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
    }),
  );
  const kept = answer.Errors ?? [];
  if (kept.length > 0) throw new KeptObjectsError(kept.map(({ Code }) => Code));
}

async function sizeOf(
  s3: S3Bucket,
  key: string,
  signal?: AbortSignal,
): Promise<number | null> {
  try {
    const head = await s3.client.send(
      new HeadObjectCommand({ Bucket: s3.bucket, Key: checkedKey(key) }),
      signal && { abortSignal: signal },
    );
    return head.ContentLength ?? 0;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function copy(
  s3: S3Bucket,
  from: string,
  to: string,
  signal?: AbortSignal,
): ReturnType<ObjectStore['copy']> {
  try {
    const result = await s3.client.send(
      new CopyObjectCommand({
        Bucket: s3.bucket,
        Key: checkedKey(to),
        CopySource: `${s3.bucket}/${checkedKey(from)}`,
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

/** The whole objects of the bucket. */
export function s3Objects(
  s3: S3Bucket,
): Pick<
  ObjectStore,
  | 'write'
  | 'read'
  | 'size'
  | 'copy'
  | 'promote'
  | 'remove'
  | 'removePrefix'
  | 'list'
> {
  return {
    async write(key, body, size) {
      const guarded = guardedBody(body, size);
      try {
        await s3.client.send(
          new PutObjectCommand({
            Bucket: s3.bucket,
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
        const answer = await s3.client.send(
          new GetObjectCommand({ Bucket: s3.bucket, Key: checkedKey(key) }),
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

    size: (key, signal) => sizeOf(s3, key, signal),

    copy: (from, to, signal) => copy(s3, from, to, signal),

    async promote(from, to) {
      checkedKey(from);
      if ((await sizeOf(s3, to)) === null && !(await copy(s3, from, to)).copied)
        return false;
      await s3.client.send(
        new DeleteObjectCommand({ Bucket: s3.bucket, Key: from }),
      );
      return true;
    },

    async remove(key, signal) {
      signal?.throwIfAborted();
      await s3.client.send(
        new DeleteObjectCommand({ Bucket: s3.bucket, Key: checkedKey(key) }),
        signal && { abortSignal: signal },
      );
    },

    async removePrefix(prefix) {
      let batch: string[] = [];
      // A list that fails still loses the keys that it gave, so the next run
      // of the same deletion starts with a shorter list.
      try {
        for await (const item of objectsUnder(s3, checkedPrefix(prefix))) {
          batch.push(item.key);
          if (batch.length === deleteBatch) {
            const full = batch;
            batch = [];
            await removeKeys(s3, full);
          }
        }
      } finally {
        await removeKeys(s3, batch);
      }
    },

    list(prefix, signal) {
      return objectsUnder(s3, checkedPrefix(prefix), signal);
    },
  };
}
