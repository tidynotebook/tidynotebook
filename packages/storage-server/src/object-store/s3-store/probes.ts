import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListMultipartUploadsCommand,
  PutObjectCommand,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { probeKey } from '../keys.ts';
import type { ObjectStore } from '../port.ts';
import {
  createWriteProbe,
  failedWriteCheckMs,
  writeCheckMs,
} from '../write-probe.ts';
import type { S3Bucket } from './bucket.ts';

/** Whether the bucket answers a read, takes a write and lists its sessions. */
export function s3Probes(
  s3: S3Bucket,
): Required<Pick<ObjectStore, 'probe' | 'probeMultipartListing'>> {
  let multipartCheck:
    | {
        readonly result: 'ok' | 'denied';
        readonly until: number;
      }
    | undefined;
  let checkingMultipart: Promise<'ok' | 'denied' | 'unavailable'> | undefined;
  async function checkMultipartListing(signal: AbortSignal) {
    try {
      await s3.client.send(
        new ListMultipartUploadsCommand({ Bucket: s3.bucket, MaxUploads: 1 }),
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
        await s3.client.send(new HeadBucketCommand({ Bucket: s3.bucket }));
        return true;
      } catch {
        return false;
      }
    },
    writeReadRemove: async () => {
      const mark = randomUUID();
      await s3.client.send(
        new PutObjectCommand({
          Bucket: s3.bucket,
          Key: probeObject,
          Body: mark,
          ContentLength: Buffer.byteLength(mark),
        }),
      );
      const read = await s3.client.send(
        new GetObjectCommand({ Bucket: s3.bucket, Key: probeObject }),
      );
      const text = (await read.Body?.transformToString()) ?? '';
      await s3.client.send(
        new DeleteObjectCommand({ Bucket: s3.bucket, Key: probeObject }),
      );
      if (text !== mark)
        throw new Error(
          'Tidy Notebook: the probe object read back other bytes.',
        );
    },
    now: Date.now,
  });

  return {
    probe,

    probeMultipartListing(signal) {
      if (multipartCheck && performance.now() < multipartCheck.until)
        return Promise.resolve(multipartCheck.result);
      checkingMultipart ??= checkMultipartListing(signal).finally(() => {
        checkingMultipart = undefined;
      });
      return checkingMultipart;
    },
  };
}
