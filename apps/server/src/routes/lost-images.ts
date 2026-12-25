/**
 * Images whose records the server lost when it came back from a backup.
 *
 * The file store can still hold their bytes. A device names the digests that
 * it knows, and this module makes an attachment object from the bytes, as an
 * upload does. The device then finalizes the object with the usual request,
 * so the limits and the checks of a save are the same.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { requestValidator } from '@tidynotebook/api-contract';
import {
  OperationalError,
  type Actor,
  type AttachmentMediaType,
} from '@tidynotebook/core';
import {
  attachmentKey,
  type AttachmentStore,
} from '@tidynotebook/storage-server';
import { requireSessionActor } from '../auth/actor.ts';
import { mebibyte } from '../config.ts';
import { inspectImage } from '../jobs/inspect-image.ts';
import { ForbiddenError, RequestContractError } from '../plugins/problem.ts';
import type { HandlerMap } from '../plugins/register.ts';
import { readText } from './files.ts';

const isImagesBody = (
  body: unknown,
): body is { readonly digests: readonly string[] } =>
  requestValidator('findImages', 'body')?.(body) === true;

export type FoundImage =
  | { readonly digest: string; readonly state: 'missing' | 'later' }
  | {
      readonly digest: string;
      readonly state: 'found';
      readonly objectId: string;
    };

/** How much one request reads from the file store, and for how long. */
const readLimits = { bytes: 40 * mebibyte, ms: 10_000 };

/** What this module needs to know and do for one digest. */
export type ImageSource = {
  /** The object that has the digest already, or `gone`, or `null`. */
  readonly known: (
    digest: string,
  ) => { readonly objectId: string } | 'gone' | null;
  readonly size: (digest: string) => Promise<number | null>;
  /** Makes an object from the bytes, or answers `null` for no image. */
  readonly read: (digest: string, size: number) => Promise<string | null>;
};

/**
 * Finds the images one at a time. The first read always runs, so a request
 * makes progress. The images after the limits wait for the next request.
 */
export async function findImages(
  digests: readonly string[],
  source: ImageSource,
  limits = readLimits,
  now: () => number = Date.now,
): Promise<readonly FoundImage[]> {
  const started = now();
  let bytes = 0;
  let isFull = false;
  const find = async (digest: string): Promise<FoundImage> => {
    const known = source.known(digest);
    if (known === 'gone') return { digest, state: 'missing' };
    const size = await source.size(digest);
    if (size === null) return { digest, state: 'missing' };
    if (known) return { digest, state: 'found', objectId: known.objectId };
    if (
      bytes > 0 &&
      (isFull || bytes + size > limits.bytes || now() - started > limits.ms)
    )
      return { digest, state: 'later' };
    try {
      const objectId = await source.read(digest, size);
      return objectId === null
        ? { digest, state: 'missing' }
        : { digest, state: 'found', objectId };
    } catch (error) {
      if (bytes === 0 || !(error instanceof OperationalError)) throw error;
      isFull = true;
      return { digest, state: 'later' };
    } finally {
      bytes += size;
    }
  };
  const images: FoundImage[] = [];
  for (const digest of digests) images.push(await find(digest));
  return images;
}

/** The type that the first bytes of an image state, or `null`. */
export function imageTypeOf(start: Uint8Array): AttachmentMediaType | null {
  const text = Buffer.from(start).toString('latin1');
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (/^GIF8[79]a/.test(text)) return 'image/gif';
  if (/^RIFF.{4}WEBP/s.test(text)) return 'image/webp';
  return null;
}

async function firstBytes(path: string): Promise<Uint8Array> {
  await using file = await open(path);
  const { buffer, bytesRead } = await file.read(Buffer.alloc(12), 0, 12, 0);
  return buffer.subarray(0, bytesRead);
}

export function createLostImageHandlers(
  store: AttachmentStore,
  { attachmentBytes }: { readonly attachmentBytes: number },
  scratch: string,
): HandlerMap {
  const readImage = async (
    actor: Actor,
    workspaceId: string,
    digest: string,
    size: number,
  ): Promise<string | null> => {
    if (size > attachmentBytes) return null;
    const key = attachmentKey(workspaceId, digest);
    const bytes = await store.objects.read(key);
    if (bytes === null) return null;
    const id = randomUUID();
    const path = join(scratch, `lost-image-${id}`);
    const hasher = createHash('sha256');
    try {
      await mkdir(scratch, { recursive: true });
      await pipeline(
        bytes,
        new Transform({
          transform(chunk: Buffer, _encoding, done) {
            hasher.update(chunk);
            done(null, chunk);
          },
        }),
        createWriteStream(path),
      );
      const type = imageTypeOf(await firstBytes(path));
      if (hasher.digest('hex') !== digest || type === null) return null;
      const image = await inspectImage(path, type);
      if (!image.ok) return null;
      await store.saveTemporaryAttachment(actor, workspaceId, {
        id,
        digest,
        size: BigInt(size),
        mediaType: image.mediaType,
        width: image.width,
        height: image.height,
      });
      // The cleanup can take the bytes before the row names them.
      return (await store.objects.size(key)) === null ? null : id;
    } finally {
      await unlink(path).catch(() => {});
    }
  };

  return {
    findImages: async (request) => {
      const { actor } = requireSessionActor(request);
      const workspaceId = readText(request.params, 'workspaceId');
      const { body } = request;
      if (!isImagesBody(body))
        throw new RequestContractError('body', [
          { path: '/digests', message: 'The digests are invalid.' },
        ]);
      const grant = actor.grants.find(
        (item) => item.workspaceId === workspaceId,
      );
      if (!grant?.actions.includes('write')) throw new ForbiddenError();
      const known = await store.knownDigests(actor, workspaceId, body.digests);
      const images = await findImages(body.digests, {
        known: (digest) => {
          const state = known.get(digest);
          return state?.kind === 'gone' ? 'gone' : (state ?? null);
        },
        size: (digest) =>
          store.objects.size(attachmentKey(workspaceId, digest)),
        read: (digest, size) => readImage(actor, workspaceId, digest, size),
      });
      return { status: 200, mediaType: 'application/json', body: { images } };
    },
  };
}
