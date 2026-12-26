import { OperationalError } from '@tidynotebook/core';
import {
  attachmentKey,
  IncompleteListError,
  isRefusedObjectError,
  stagingKey,
  workspaceAttachmentsPrefix,
  type ObjectStore,
} from '../object-store/index.ts';
import type { ArchivePlanRow, UncheckedImages } from './port.ts';

/** How long an export waits for the object store before its first byte. */
const lookLimitMs = 30_000;

/**
 * The most images that the store is asked for one by one, and the most
 * questions at once. An S3 store bills one list of 1,000 names like about
 * twelve single questions.
 */
const mostSingleLooks = 12;

/** The name reaches the log, where it tells this fault from one of the database. */
class ObjectStoreUnavailableError extends OperationalError {
  constructor(cause: unknown) {
    super(
      'unavailable',
      'The object store did not answer which images it holds.',
      { cause },
    );
    this.name = 'ObjectStoreUnavailableError';
  }
}

/**
 * The files of the images whose bytes the store does not hold at the planned
 * size, so an export can name them and does not stop in the middle.
 *
 * A list only shows which images are there. Each other image is asked for by
 * its own key before it counts as missing, because a list can be late or have
 * no sizes.
 *
 * The answer is a reason when the store works and still cannot say which images
 * it holds. A store that gives no answer is not a store without the image, so
 * each other failure is thrown. The caller holds no transaction, because the
 * look can take seconds.
 */
export async function missingImages(
  objects: Pick<ObjectStore, 'list' | 'size'>,
  workspaceId: string,
  files: readonly ArchivePlanRow[],
  signal: AbortSignal,
  limitMs = lookLimitMs,
): Promise<ReadonlySet<string> | UncheckedImages> {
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
  const limit = AbortSignal.timeout(limitMs);
  const limited = AbortSignal.any([signal, limit]);
  const look: { question: 'list' | 'size'; isAnswered: boolean } = {
    question: 'list',
    isAnswered: false,
  };

  async function listed(
    keys: ReadonlySet<string>,
  ): Promise<ReadonlyMap<string, number>> {
    const sizes = new Map<string, number>();
    if (keys.size <= mostSingleLooks) return sizes;
    const prefix = workspaceAttachmentsPrefix(workspaceId);
    for await (const { key, size } of objects.list(prefix, limited)) {
      look.isAnswered = true;
      if (keys.has(key)) sizes.set(key, size);
      if (sizes.size === keys.size) break;
    }
    return sizes;
  }

  async function asked(
    keys: ReadonlySet<string>,
  ): Promise<ReadonlyMap<string, number>> {
    look.question = 'size';
    const sizes = new Map<string, number>();
    const all = [...keys];
    for (let start = 0; start < all.length; start += mostSingleLooks) {
      limited.throwIfAborted();
      await Promise.all(
        all.slice(start, start + mostSingleLooks).map(async (key) => {
          const size = await objects.size(key, limited);
          look.isAnswered = true;
          if (size !== null) sizes.set(key, size);
        }),
      );
    }
    return sizes;
  }

  try {
    const inList = await listed(new Set(images.map((image) => image.finished)));
    const unseen = images.filter(
      (image) => inList.get(image.finished) !== image.size,
    );
    const finished = await asked(
      new Set(unseen.map((image) => image.finished)),
    );
    // A read opens the staged bytes only when there are no finished ones.
    const staged = await asked(
      new Set(
        unseen.flatMap((image) =>
          finished.has(image.finished) ? [] : [image.staged],
        ),
      ),
    );
    return new Set(
      unseen.flatMap((image) =>
        (finished.get(image.finished) ?? staged.get(image.staged)) ===
        image.size
          ? []
          : [image.fileId],
      ),
    );
  } catch (error) {
    signal.throwIfAborted();
    if (isRefusedObjectError(error, look.question)) return 'refused';
    if (error instanceof IncompleteListError) return 'incomplete_list';
    if (limit.aborted && look.isAnswered) return 'time_limit';
    throw new ObjectStoreUnavailableError(error);
  }
}
