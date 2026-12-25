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
  type ImageCaches,
  type KeptFile,
  type KeptImage,
} from '../../lib/kept-images.ts';

/** The part of the browser locks that the keeper uses. */
export type ImageLocks = {
  request(
    name: string,
    options: LockOptions,
    run: (lock: Lock | null) => Promise<void> | undefined,
  ): Promise<unknown>;
};

export type ImageKeeperPorts = {
  /** The storage for the next start, or `null` in a page that has none. */
  readonly caches: () => ImageCaches | null;
  readonly locks: () => ImageLocks | null;
};

/** One image that this tab works on. */
export type HeldImage = {
  /** Removes the image from the storage and gives it free. */
  readonly drop: () => Promise<void>;
};

const lockOf = (id: string): string => `notesapp-image:${id}`;

export function createImageKeeper({ caches, locks }: ImageKeeperPorts) {
  /** `kept` settles after the write of the file, so no late write is left. */
  const held = (
    id: string,
    kept: Promise<unknown>,
    unlock: () => void,
  ): HeldImage => ({
    drop: async () => {
      const store = caches();
      await kept.catch(() => {});
      if (store !== null) await dropKeptImage(store, id).catch(() => {});
      unlock();
    },
  });

  return {
    /** Whether this page can keep an image for the next start. */
    canKeep: (): boolean => caches() !== null,
    /** Keeps one image for the next start while this tab works on it. */
    hold: (image: KeptImage, file: File): HeldImage => {
      const { promise, resolve } = Promise.withResolvers<void>();
      locks()
        ?.request(lockOf(image.id), {}, () => promise)
        .catch(() => {});
      const store = caches();
      const kept =
        store === null ? Promise.resolve() : keepImage(store, image, file);
      // The upload goes on in this page also when the storage is full.
      kept.catch(() => {});
      return held(image.id, kept, resolve);
    },
    /** Takes the images of an account that no tab works on. */
    takeLeft: async (
      accountId: string,
      take: (left: KeptFile, image: HeldImage) => void,
    ): Promise<void> => {
      const store = caches();
      if (store === null) return;
      for (const left of await keptImagesOf(store, accountId)) {
        const { id } = left.image;
        const { promise, resolve } = Promise.withResolvers<void>();
        locks()
          ?.request(lockOf(id), { ifAvailable: true }, (lock) => {
            if (lock === null) return undefined;
            take(left, held(id, Promise.resolve(), resolve));
            return promise;
          })
          .catch(() => {});
      }
    },
  };
}
