/**
 * The storage of the images on their way, and the tab that has each one.
 *
 * A lock names the tab that works on an image, so another tab does not show it
 * as left behind.
 */
import {
  dropKeptImage,
  keepImage,
  keptImagesOf,
  moveKeptImage,
  readKeptImage,
  type ImageCaches,
  type KeptFile,
  type KeptImage,
} from '../../lib/kept-images.ts';

/** The part of the browser locks that the keeper uses. */
export type ImageLocks = {
  request(
    name: string,
    options: LockOptions,
    run: (lock: Lock | null) => Promise<void>,
  ): Promise<unknown>;
};

export type ImageKeeperPorts = {
  /** The storage for the next start, or `null` in a page that has none. */
  readonly caches: () => ImageCaches | null;
  readonly locks: () => ImageLocks | null;
};

/** One image that this tab works on. */
export type HeldImage = {
  /** Whether the storage has the file. It settles after the write. */
  readonly kept: Promise<boolean>;
  /** Writes another place of the image for the next start. */
  readonly move: (place: Uint8Array | null) => Promise<void>;
  /** Removes the image from the storage and gives it free. */
  readonly drop: () => Promise<void>;
  /** Gives the image free and leaves it in the storage. */
  readonly leave: () => Promise<void>;
};

const lockOf = (id: string): string => `notesapp-image:${id}`;

export function createImageKeeper({ caches, locks }: ImageKeeperPorts) {
  const held = (
    id: string,
    kept: Promise<boolean>,
    unlock: () => void,
  ): HeldImage => {
    // One write after the other, so no late write follows a removal.
    let last: Promise<unknown> = kept;
    const then = (
      write: (store: ImageCaches) => Promise<void>,
    ): Promise<void> => {
      const next = last.then(async () => {
        const store = caches();
        if (store !== null && (await kept)) await write(store);
      });
      const settled = next.catch(() => {});
      last = settled;
      return settled;
    };
    return {
      kept,
      move: (place) =>
        then((store) =>
          moveKeptImage(store, id, place === null ? null : [...place]),
        ),
      drop: () => then((store) => dropKeptImage(store, id)).then(unlock),
      leave: () => last.then(unlock),
    };
  };

  return {
    /** Keeps one image for the next start while this tab works on it. */
    hold: (image: KeptImage, file: File): HeldImage => {
      const { promise, resolve } = Promise.withResolvers<void>();
      locks()
        ?.request(lockOf(image.id), {}, () => promise)
        .catch(() => {});
      const store = caches();
      // The upload goes on in this page also when the storage is full.
      const kept =
        store === null
          ? Promise.resolve(false)
          : keepImage(store, image, file).then(
              () => true,
              () => false,
            );
      return held(image.id, kept, resolve);
    },
    /** Takes the images of an account that no tab works on, in their order. */
    takeLeft: async (
      accountId: string,
      take: (left: KeptFile, image: HeldImage) => void,
    ): Promise<void> => {
      const store = caches();
      if (store === null) return;
      for (const { id } of await keptImagesOf(store, accountId)) {
        const { promise, resolve } = Promise.withResolvers<void>();
        const asked = Promise.withResolvers<void>();
        const request = locks()?.request(
          lockOf(id),
          { ifAvailable: true },
          async (lock) => {
            // Another tab can have used or moved the image since the list.
            const left = lock === null ? null : await readKeptImage(store, id);
            if (left === null) return;
            take(left, held(id, Promise.resolve(true), resolve));
            asked.resolve();
            await promise;
          },
        );
        // A request that takes nothing ends by itself.
        await Promise.race([asked.promise, request?.catch(() => {})]);
      }
    },
  };
}
