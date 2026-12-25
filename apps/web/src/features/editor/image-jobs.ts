/** The images that are not in their notes yet, and what each one waits for. */
import { generateUUID } from '@tidynotebook/core';
import type { KeptImage } from '../../lib/kept-images.ts';
import type { ReloadGuard } from '../../lib/screen-writer.ts';
import type { createImageKeeper, HeldImage } from './image-keeper.ts';
import type { ImageProblem, UploadedImage } from './upload-image.ts';

/** The note that an image belongs to. */
export type ImageNote = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  /** The name for the messages. */
  readonly name: string;
};

/** The server and the device that an image goes to. */
export type ImageSource = {
  readonly upload: (
    note: ImageNote,
    file: File,
    signal: AbortSignal,
  ) => Promise<UploadedImage | ImageProblem>;
  /** Puts the image in the stored document of a note with no editor here. */
  readonly write: (
    note: ImageNote,
    image: UploadedImage,
    place: Uint8Array | null,
  ) => Promise<Inserted>;
};

/** Where the image goes. */
export type ImagePlace = {
  /** A place of the note document, or `null` for the end of the note. */
  readonly place: Uint8Array | null;
  /** The length of the selected text before the place that it replaces. */
  readonly replaces: number;
};

export type Inserted = { readonly place: Uint8Array | null } | ImageProblem;

/** One image that is not in its note yet. */
export type WaitingImage = {
  readonly id: string;
  readonly note: ImageNote;
  readonly fileName: string;
  readonly state: 'waiting' | 'uploading' | 'failed';
  readonly problem: string;
  readonly canRetry: boolean;
  /** The device has the file for the next start. */
  readonly isKept: boolean;
};

export type ImageQueueState = {
  readonly images: readonly WaitingImage[];
  /** The revision of each image that went up in this page, by its path. */
  readonly recent: ReadonlyMap<string, string>;
  /** The notes on the screen, which show the messages of their own images. */
  readonly shown: ReadonlySet<string>;
};

export type Job = {
  waiting: WaitingImage;
  readonly source: ImageSource;
  readonly file: File;
  /** Images with one place go in from the lowest to the highest. */
  readonly order: number;
  at: ImagePlace;
  uploaded: UploadedImage | null;
  readonly held: HeldImage;
  /** Ends the work that runs or waits. */
  work: AbortController;
};

export const keyOf = ({ accountId, workspaceId, fileId }: ImageNote): string =>
  JSON.stringify([accountId, workspaceId, fileId]);

const isSame = (one: Uint8Array | null, other: Uint8Array | null): boolean =>
  one === other ||
  (one !== null &&
    one.length === other?.length &&
    one.every((byte, index) => byte === other[index]));

/** The page closed, or the person signed out, during the upload. */
const uploadStopped = 'The upload stopped before it was complete.';

/** A job for an image, new or as an earlier page left it. */
export function jobOf({
  kept: { id, noteName, fileName, place, order, ...where },
  source,
  file,
  held,
  state,
}: Pick<Job, 'source' | 'file' | 'held'> & {
  readonly kept: KeptImage;
  readonly state: 'waiting' | 'failed';
}): Job {
  return {
    waiting: {
      id,
      note: { ...where, name: noteName },
      fileName,
      state,
      problem: state === 'failed' ? uploadStopped : '',
      canRetry: state === 'failed',
      isKept: state === 'failed',
    },
    source,
    file,
    held,
    order,
    at: { place: place === null ? null : Uint8Array.from(place), replaces: 0 },
    uploaded: null,
    work: new AbortController(),
  };
}

export function newJob(
  keeper: Pick<ReturnType<typeof createImageKeeper>, 'hold'>,
  source: ImageSource,
  { name: noteName, ...where }: ImageNote,
  file: File,
  at: ImagePlace,
  order: number,
): Job {
  const id = generateUUID();
  const place = at.place === null ? null : [...at.place];
  const kept = { id, ...where, noteName, fileName: file.name, order, place };
  const held = keeper.hold(kept, file);
  const job = jobOf({ kept, source, file, held, state: 'waiting' });
  job.at = at;
  return job;
}

/**
 * Later images that wait at the place of `job` go in after it. An earlier one
 * that failed keeps the place, which is before the image of `job`.
 */
export async function follow(
  jobs: Iterable<Job>,
  job: Job,
  place: Uint8Array | null,
): Promise<void> {
  const samePlace = [...jobs].filter(
    (other) =>
      other !== job &&
      keyOf(other.waiting.note) === keyOf(job.waiting.note) &&
      isSame(other.at.place, job.at.place),
  );
  const followers = samePlace.filter((other) => other.order > job.order);
  // The image of `job` replaced the selected text, so no other one does.
  for (const other of samePlace) other.at = { ...other.at, replaces: 0 };
  for (const other of followers) other.at = { place, replaces: 0 };
  await Promise.all(followers.map(({ held }) => held.move(place)));
}

/** Whether an image can still go into its note. */
export const canGo = ({ waiting }: Job): boolean =>
  waiting.state !== 'failed' || waiting.canRetry;

/** The images of a page and their state for the screens. */
export function createImageBoard(guard: ReloadGuard) {
  const jobs = new Map<string, Job>();
  const listeners = new Set<() => void>();
  let state: ImageQueueState = {
    images: [],
    recent: new Map(),
    shown: new Set(),
  };
  guard.open();

  const running = (): boolean =>
    [...jobs.values()].some(({ waiting }) => waiting.state !== 'failed');

  const jobsOf = (accountId: string): readonly Job[] =>
    [...jobs.values()].filter(
      ({ waiting }) => waiting.note.accountId === accountId,
    );

  const publish = (
    next: Partial<Omit<ImageQueueState, 'images'>> = {},
  ): void => {
    const images = [...jobs.values()].map((job) => job.waiting);
    state = { ...state, ...next, images };
    // A reload ends the work of the page and loses a file that only it has.
    guard.set(
      running() ||
        [...jobs.values()].some((job) => canGo(job) && !job.waiting.isKept),
    );
    for (const listener of [...listeners]) listener();
  };

  const change = (job: Job, next: Partial<WaitingImage>): void => {
    job.waiting = { ...job.waiting, ...next };
    publish();
  };

  const remove = async (ids: readonly string[]): Promise<void> => {
    const removed = ids.flatMap((id) => jobs.get(id) ?? []);
    for (const job of removed) {
      job.work.abort();
      jobs.delete(job.waiting.id);
    }
    publish();
    for (const job of removed) await job.held.drop();
  };

  return {
    jobs,
    running,
    publish,
    change,
    remove,
    state: (): ImageQueueState => state,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /**
     * Ends all work at a sign-out. The files wait on the device for their
     * account. An image that the device could not keep stays here as failed.
     */
    stop: async (): Promise<void> => {
      const stopped = [...jobs.values()];
      for (const job of stopped) {
        job.work.abort();
        if (job.waiting.state !== 'failed')
          job.waiting = {
            ...job.waiting,
            state: 'failed',
            problem: uploadStopped,
            canRetry: true,
          };
      }
      publish();
      for (const job of stopped) {
        if (canGo(job) && !(await job.held.kept)) continue;
        jobs.delete(job.waiting.id);
        publish();
        await job.held.leave();
      }
    },
    /** Removes each image that this page still has. */
    clear: (): Promise<void> => remove([...jobs.keys()]),
    /** Whether an image of the account can still go into its note. */
    waitsFor: (accountId: string): boolean => jobsOf(accountId).some(canGo),
    /** Whether the device has each image that can still go into its note. */
    keeps: async (accountId: string): Promise<boolean> => {
      const waiting = jobsOf(accountId).filter(canGo);
      const kept = await Promise.all(waiting.map(({ held }) => held.kept));
      return kept.every(Boolean);
    },
    removeAccount: (accountId: string): Promise<void> =>
      remove(jobsOf(accountId).map(({ waiting }) => waiting.id)),
  };
}
