import {
  AbortMultipartUploadCommand,
  CreateMultipartUploadCommand,
  PutObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { uploadMarkerSuffix } from '../keys.ts';
import type { ObjectStore, PendingUpload } from '../port.ts';
import { checkedKey, checkedPrefix, type S3Bucket } from './bucket.ts';
import { completeUpload } from './complete-upload.ts';
import { isMissing } from './errors.ts';
import { guardedBody } from './guarded-body.ts';
import { objectsUnder } from './objects.ts';
import {
  abortSession,
  markerOf,
  partsOf,
  removeUploadMarker,
  uploadIdOf,
  uploadParts,
} from './upload-session.ts';

async function lastUploadPartActivity(
  s3: S3Bucket,
  key: string,
  signal?: AbortSignal,
): Promise<Date | null> {
  const uploadId = await uploadIdOf(s3, checkedKey(key), signal);
  if (uploadId === null) return null;
  let latest: Date | null = null;
  try {
    for await (const { LastModified } of uploadParts(
      s3,
      key,
      uploadId,
      signal,
    )) {
      if (LastModified === undefined)
        throw new Error('An upload part has no modification time.');
      if (latest === null || LastModified > latest) latest = LastModified;
    }
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  return latest;
}

/** The uploads in parts of the bucket. */
export function s3Uploads(
  s3: S3Bucket,
): Pick<
  ObjectStore,
  | 'declaredSize'
  | 'startUpload'
  | 'writePart'
  | 'listParts'
  | 'completeUpload'
  | 'abortUpload'
  | 'uploadSession'
  | 'abortUploadSession'
  | 'removeUploadMarker'
  | 'listUploads'
  | 'lastUploadActivity'
  | 'lastUploadPartActivity'
> {
  const lastActivity: ObjectStore['lastUploadActivity'] = (key, signal) =>
    lastUploadPartActivity(s3, key, signal);
  return {
    async declaredSize(key) {
      return (await markerOf(s3, checkedKey(key)))?.size ?? null;
    },

    async startUpload(key, size) {
      const created = await s3.client.send(
        new CreateMultipartUploadCommand({
          Bucket: s3.bucket,
          Key: checkedKey(key),
        }),
      );
      const identifier = created.UploadId;
      if (identifier === undefined || identifier === '')
        throw new Error('Tidy Notebook: the object store started no upload.');
      const marker = `${identifier}\n${String(size)}`;
      try {
        await s3.client.send(
          new PutObjectCommand({
            Bucket: s3.bucket,
            Key: `${key}${uploadMarkerSuffix}`,
            Body: marker,
            ContentLength: Buffer.byteLength(marker),
          }),
        );
      } catch (error) {
        // An upload with no marker is one that nothing finds again, so it
        // goes at once.
        await s3.client
          .send(
            new AbortMultipartUploadCommand({
              Bucket: s3.bucket,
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
        const uploadId = await uploadIdOf(s3, checkedKey(key), signal);
        if (uploadId === null) {
          guarded.checked.destroy();
          return false;
        }
        await s3.client.send(
          new UploadPartCommand({
            Bucket: s3.bucket,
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
      const uploadId = await uploadIdOf(s3, checkedKey(key), signal);
      if (uploadId === null) return null;
      try {
        return await partsOf(s3, key, uploadId, signal);
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    completeUpload: (key, parts, signal, completion) =>
      completeUpload(s3, key, parts, signal, completion),

    async abortUpload(key, signal) {
      signal?.throwIfAborted();
      const uploadId = await uploadIdOf(s3, checkedKey(key), signal);
      if (uploadId !== null) await abortSession(s3, key, uploadId, signal);
      await removeUploadMarker(s3, key, signal);
    },

    uploadSession: (key, signal) => uploadIdOf(s3, checkedKey(key), signal),

    async abortUploadSession(key, sessionId, signal) {
      checkedKey(key);
      signal?.throwIfAborted();
      const uploadId = sessionId ?? (await uploadIdOf(s3, key, signal));
      if (uploadId !== null) await abortSession(s3, key, uploadId, signal);
      if (sessionId === null) await removeUploadMarker(s3, key, signal);
    },

    removeUploadMarker: (key, signal) => removeUploadMarker(s3, key, signal),

    async *listUploads(prefix, signal): AsyncGenerator<PendingUpload> {
      for await (const item of objectsUnder(s3, checkedPrefix(prefix), signal))
        if (item.key.endsWith(uploadMarkerSuffix))
          yield {
            key: item.key.slice(0, -uploadMarkerSuffix.length),
            startedAt: item.modifiedAt,
          };
    },

    lastUploadActivity: lastActivity,
    lastUploadPartActivity: lastActivity,
  };
}
