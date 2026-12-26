import { OperationalError } from '@tidynotebook/core';
import {
  attachmentKey,
  isRefusedObjectError,
  stagedAttachmentsPrefix,
  stagingKey,
  workspaceAttachmentsPrefix,
  type ObjectStore,
} from '../object-store/index.ts';
import type { ArchivePlanRow } from './port.ts';

/** How long an export waits for the object store before its first byte. */
const lookLimitMs = 30_000;

/**
 * The most images that the store is asked for one by one. An S3 store bills one
 * list of 1,000 names like about twelve single questions.
 */
const mostSingleLooks = 12;

/** The size of each object of `keys` that the store holds below `prefix`. */
async function sizesOf(
  objects: Pick<ObjectStore, 'list' | 'size'>,
  prefix: string,
  keys: ReadonlySet<string>,
  signal: AbortSignal,
): Promise<ReadonlyMap<string, number>> {
  const sizes = new Map<string, number>();
  if (keys.size <= mostSingleLooks) {
    await Promise.all(
      [...keys].map(async (key) => {
        const size = await objects.size(key, signal);
        if (size !== null) sizes.set(key, size);
      }),
    );
    return sizes;
  }
  for await (const { key, size } of objects.list(prefix, signal)) {
    if (keys.has(key)) sizes.set(key, size);
    if (sizes.size === keys.size) break;
  }
  return sizes;
}

/**
 * The files of the images whose bytes the store does not hold at the planned
 * size, so an export can name them and does not stop in the middle.
 *
 * The answer is `null` when the store refuses the question, because its key can
 * read each image and still not list them. A store that gives no answer is not
 * a store without the image, so each other failure is thrown. The caller holds
 * no transaction, because a list can take seconds.
 */
export async function missingImages(
  objects: Pick<ObjectStore, 'list' | 'size'>,
  workspaceId: string,
  files: readonly ArchivePlanRow[],
  signal: AbortSignal,
  limitMs = lookLimitMs,
): Promise<ReadonlySet<string> | null> {
  const images = files.flatMap(({ fileId, size, image }) =>
    image === null
      ? []
      : [
          {
            fileId,
            size,
            finished: attachmentKey(workspaceId, image.digest),
            staged: stagingKey(image.objectId),
          },
        ],
  );
  const limited = AbortSignal.any([signal, AbortSignal.timeout(limitMs)]);
  try {
    const finished = await sizesOf(
      objects,
      workspaceAttachmentsPrefix(workspaceId),
      new Set(images.map((image) => image.finished)),
      limited,
    );
    // A read opens the staged bytes only when there are no finished ones.
    const staged = await sizesOf(
      objects,
      stagedAttachmentsPrefix,
      new Set(
        images.flatMap((image) =>
          finished.has(image.finished) ? [] : [image.staged],
        ),
      ),
      limited,
    );
    limited.throwIfAborted();
    return new Set(
      images.flatMap((image) =>
        (finished.get(image.finished) ?? staged.get(image.staged)) ===
        image.size
          ? []
          : [image.fileId],
      ),
    );
  } catch (error) {
    signal.throwIfAborted();
    if (isRefusedObjectError(error)) return null;
    throw new OperationalError(
      'unavailable',
      'The object store did not answer which images it holds.',
      { cause: error },
    );
  }
}
