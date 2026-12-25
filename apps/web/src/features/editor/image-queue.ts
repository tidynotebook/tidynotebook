/**
 * The images that go up and then into their notes.
 *
 * The queue lives as long as the page and not as long as the editor, because a
 * large photo needs more time than a person stays in a note. Each image keeps
 * its note and its place in it. The open editor takes the image as one edit of
 * the person. A closed note takes it through `write-stored-image.ts`.
 */
import { generateUUID } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import { imageUploadInterruption } from '../../lib/image-upload-feedback.ts';
import type { KeptImage } from '../../lib/kept-images.ts';
import {
  createReloadGuard,
  type ReloadGuard,
} from '../../lib/screen-writer.ts';
import {
  createImageKeeper,
  type HeldImage,
  type ImageKeeperPorts,
} from './image-keeper.ts';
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

/** The open editor of one note. */
export type ImageEditor = {
  /** Answers `null` when the editor closed before it took the image. */
  readonly insert: (
    image: UploadedImage,
    place: ImagePlace,
  ) => Promise<Inserted | null>;
};

/** One image that is not in its note yet. */
export type WaitingImage = {
  readonly id: string;
  readonly note: ImageNote;
  readonly fileName: string;
  readonly state: 'waiting' | 'uploading' | 'failed';
  readonly problem: string;
  readonly canRetry: boolean;
};

export type ImageQueueState = {
  readonly images: readonly WaitingImage[];
  /** The revision of each image that went up in this page, by its path. */
  readonly recent: ReadonlyMap<string, string>;
  /** The notes on the screen, which show the messages of their own images. */
  readonly shown: ReadonlySet<string>;
};

export type ImageQueuePorts = ImageKeeperPorts & {
  readonly guard: ReloadGuard;
};

type Job = {
  waiting: WaitingImage;
  readonly source: ImageSource;
  readonly file: File;
  at: ImagePlace;
  uploaded: UploadedImage | null;
  readonly held: HeldImage;
};

const keyOf = ({ accountId, workspaceId, fileId }: ImageNote): string =>
  JSON.stringify([accountId, workspaceId, fileId]);

const isSame = (one: Uint8Array | null, other: Uint8Array | null): boolean =>
  one === other ||
  (one !== null &&
    one.length === other?.length &&
    one.every((byte, index) => byte === other[index]));

/** What the message says for an image that an earlier page left. */
const pageEnded = 'The app closed before the upload ended.';

/** A job for an image, new or as an earlier page left it. */
function jobOf({
  kept: { id, noteName, fileName, place, ...where },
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
      problem: state === 'failed' ? pageEnded : '',
      canRetry: state === 'failed',
    },
    source,
    file,
    held,
    at: { place: place === null ? null : Uint8Array.from(place), replaces: 0 },
    uploaded: null,
  };
}

function newJob(
  keeper: Pick<ReturnType<typeof createImageKeeper>, 'hold'>,
  source: ImageSource,
  { name: noteName, ...where }: ImageNote,
  file: File,
  at: ImagePlace,
): Job {
  const id = generateUUID();
  const place = at.place === null ? null : [...at.place];
  const kept = { id, ...where, noteName, fileName: file.name, place };
  const held = keeper.hold(kept, file);
  const job = jobOf({ kept, source, file, held, state: 'waiting' });
  job.at = at;
  return job;
}

/** Images that wait at the place of `job` go in after it, in their order. */
function follow(jobs: Iterable<Job>, job: Job, place: Uint8Array | null): void {
  for (const other of jobs)
    if (
      other !== job &&
      keyOf(other.waiting.note) === keyOf(job.waiting.note) &&
      isSame(other.at.place, job.at.place)
    )
      other.at = { place, replaces: 0 };
}

export type ImageQueue = ReturnType<typeof createImageQueue>;

export function createImageQueue(ports: ImageQueuePorts) {
  const jobs = new Map<string, Job>();
  const editors = new Map<string, ImageEditor>();
  const keeper = createImageKeeper(ports);
  // One upload at a time for each note, so its images stay in their order.
  const lines = new Map<string, Promise<void>>();
  const listeners = new Set<() => void>();
  let state: ImageQueueState = {
    images: [],
    recent: new Map(),
    shown: new Set(),
  };
  ports.guard.open();

  const running = (): boolean =>
    [...jobs.values()].some(({ waiting }) => waiting.state !== 'failed');

  const ofAccount = (accountId: string): readonly WaitingImage[] =>
    state.images.filter(({ note }) => note.accountId === accountId);

  const publish = (
    next: Partial<Omit<ImageQueueState, 'images'>> = {},
  ): void => {
    const images = [...jobs.values()].map((job) => job.waiting);
    state = { ...state, ...next, images };
    ports.guard.set(running());
    for (const listener of [...listeners]) listener();
  };

  const change = (job: Job, next: Partial<WaitingImage>): void => {
    job.waiting = { ...job.waiting, ...next };
    publish();
  };

  const remove = async (ids: readonly string[]): Promise<void> => {
    const removed = ids.flatMap((id) => jobs.get(id) ?? []);
    for (const job of removed) jobs.delete(job.waiting.id);
    publish();
    for (const job of removed) await job.held.drop();
  };

  const put = async (job: Job, image: UploadedImage): Promise<Inserted> => {
    const { note } = job.waiting;
    const editor = editors.get(keyOf(note));
    const inserted = await editor?.insert(image, job.at);
    return inserted ?? job.source.write(note, image, job.at.place);
  };

  const run = async (job: Job): Promise<void> => {
    const { id, note } = job.waiting;
    if (!jobs.has(id)) return;
    change(job, { state: 'uploading' });
    const fail = (problem: string, canRetry: boolean): void => {
      if (jobs.has(id)) change(job, { state: 'failed', problem, canRetry });
    };
    try {
      if (job.uploaded === null) {
        const answer = await job.source.upload(note, job.file);
        if ('problem' in answer) {
          fail(answer.problem, answer.canRetry);
          return;
        }
        job.uploaded = answer;
        publish({
          recent: new Map(state.recent).set(answer.path, answer.revisionId),
        });
      }
      if (!jobs.has(id)) return;
      const inserted = await put(job, job.uploaded);
      if ('problem' in inserted) {
        fail(inserted.problem, inserted.canRetry);
        return;
      }
      follow(jobs.values(), job, inserted.place);
      await remove([id]);
    } catch {
      fail(imageUploadInterruption(), true);
    }
  };

  const start = (job: Job): void => {
    const key = keyOf(job.waiting.note);
    const line = (lines.get(key) ?? Promise.resolve()).then(() => run(job));
    lines.set(key, line);
    void line.then(() => {
      if (lines.get(key) === line) lines.delete(key);
    });
  };

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    state: (): ImageQueueState => state,
    running,
    add: (
      source: ImageSource,
      note: ImageNote,
      files: readonly File[],
      at: ImagePlace,
    ): void => {
      for (const file of files) {
        const job = newJob(keeper, source, note, file, at);
        jobs.set(job.waiting.id, job);
        start(job);
      }
      publish();
    },
    retry: (ids: readonly string[]): void => {
      for (const id of ids) {
        const job = jobs.get(id);
        if (job?.waiting.state !== 'failed') continue;
        job.waiting = { ...job.waiting, state: 'waiting', problem: '' };
        start(job);
      }
      publish();
    },
    remove,
    /** Registers the open editor of a note. The answer removes it. */
    open: (note: ImageNote, editor: ImageEditor): (() => void) => {
      const key = keyOf(note);
      editors.set(key, editor);
      return () => {
        if (editors.get(key) === editor) editors.delete(key);
      };
    },
    /** States that the screen shows a note. The answer ends it. */
    show: (fileId: string): (() => void) => {
      publish({ shown: new Set(state.shown).add(fileId) });
      return () => {
        const shown = new Set(state.shown);
        shown.delete(fileId);
        publish({ shown });
      };
    },
    /** Settles when no image is on its way. */
    settled: async (): Promise<void> => {
      while (lines.size > 0) await Promise.all(lines.values());
    },
    /** Shows the images that an earlier page of this account left. */
    findLeft: (source: ImageSource, accountId: string): Promise<void> =>
      keeper.takeLeft(accountId, ({ image: kept, file }, held) => {
        const job = jobOf({ kept, source, file, held, state: 'failed' });
        jobs.set(kept.id, job);
        publish();
      }),
    /** Whether an image of the account can still go into its note. */
    waitsFor: (accountId: string): boolean =>
      ofAccount(accountId).some(
        (image) => image.state !== 'failed' || image.canRetry,
      ),
    canKeep: keeper.canKeep,
    removeAccount: (accountId: string): Promise<void> =>
      remove(ofAccount(accountId).map(({ id }) => id)),
  };
}

/** The queue of this page. */
export const imageQueue = createImageQueue({
  caches: () => globalThis.caches ?? null,
  locks: () => globalThis.navigator?.locks ?? null,
  guard: createReloadGuard(globalThis.window, () => {}),
});

/** The images of one store. `uploaded` runs after each one is on the server. */
export function imageSourceOf(
  store: LocalStore,
  uploaded: () => void,
): ImageSource {
  return {
    upload: async ({ workspaceId }, file) => {
      const { uploadImage } = await import('./upload-image.ts');
      const answer = await uploadImage(store, workspaceId, file);
      if (!('problem' in answer)) uploaded();
      return answer;
    },
    write: async (...input) => {
      const { writeStoredImage } = await import('./write-stored-image.ts');
      return writeStoredImage(store, ...input);
    },
  };
}
