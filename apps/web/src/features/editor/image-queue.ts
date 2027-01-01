/**
 * The images that go up and then into their notes.
 *
 * The queue lives as long as the page and not as long as the editor, because a
 * large photo needs more time than a person stays in a note. Each image keeps
 * its note and its place in it. The open editor takes the image as one edit of
 * the person. A closed note takes it through `write-stored-image.ts`.
 */
import type { LocalStore } from '@tidynotebook/sync';
import { imageUploadInterruption } from '../../lib/image-upload-feedback.ts';
import {
  createReloadGuard,
  type ReloadGuard,
} from '../../lib/screen-writer.ts';
import {
  canGo,
  createImageBoard,
  follow,
  jobOf,
  keyOf,
  newJob,
  type ImageNote,
  type ImagePlace,
  type ImageSource,
  type Inserted,
  type Job,
} from './image-jobs.ts';
import { createImageKeeper, type ImageKeeperPorts } from './image-keeper.ts';
import type { UploadedImage } from './upload-image.ts';

/** The open editor of one note. */
export type ImageEditor = {
  /** Answers `null` when the editor closed before it took the image. */
  readonly insert: (
    image: UploadedImage,
    place: ImagePlace,
  ) => Promise<Inserted | null>;
};

export type ImageQueuePorts = ImageKeeperPorts & {
  readonly guard: ReloadGuard;
};

export type ImageQueue = ReturnType<typeof createImageQueue>;

const onlyRead = 'You can only read this workspace now.';

export function createImageQueue(ports: ImageQueuePorts) {
  const board = createImageBoard(ports.guard);
  const { jobs, change, publish, remove } = board;
  const editors = new Map<string, ImageEditor>();
  const keeper = createImageKeeper(ports);
  // One upload at a time for each note, so its images stay in their order.
  const lines = new Map<string, Promise<void>>();
  let onlyReads: ReadonlySet<string> = new Set();
  let lastOrder = 0;
  // A sign-out can come while the storage is read for the images of an account.
  let signOuts = 0;

  const put = async (job: Job, image: UploadedImage): Promise<Inserted> => {
    const { note } = job.waiting;
    const editor = editors.get(keyOf(note));
    const inserted = await editor?.insert(image, job.at);
    return inserted ?? job.source.write(note, image, job.at.place);
  };

  const run = async (job: Job, { signal }: AbortController): Promise<void> => {
    const { id, note } = job.waiting;
    if (signal.aborted) return;
    change(job, { state: 'uploading' });
    const fail = (problem: string, canRetry: boolean): void => {
      if (signal.aborted) return;
      change(job, { state: 'failed', problem, canRetry });
      // The next start has nothing to offer for this file.
      if (!canRetry) void job.held.drop();
    };
    try {
      if (onlyReads.has(note.workspaceId)) {
        fail(onlyRead, true);
        return;
      }
      if (job.uploaded === null) {
        const answer = await job.source.upload(note, job.file, signal);
        if (signal.aborted) return;
        if ('problem' in answer) {
          fail(answer.problem, answer.canRetry);
          return;
        }
        job.uploaded = answer;
        publish({
          recent: new Map(board.state().recent).set(
            answer.path,
            answer.revisionId,
          ),
        });
      }
      const inserted = await put(job, job.uploaded);
      if ('problem' in inserted) {
        fail(inserted.problem, inserted.canRetry);
        return;
      }
      await follow(jobs.values(), job, inserted.place);
      jobs.delete(id);
      publish();
      await job.held.drop();
    } catch {
      fail(imageUploadInterruption(), true);
    }
  };

  const start = (job: Job): void => {
    const key = keyOf(job.waiting.note);
    const work = new AbortController();
    job.work = work;
    const line = (lines.get(key) ?? Promise.resolve()).then(() =>
      run(job, work),
    );
    lines.set(key, line);
    void line.then(() => {
      if (lines.get(key) === line) lines.delete(key);
    });
  };

  return {
    subscribe: board.subscribe,
    state: board.state,
    running: board.running,
    stop: (): Promise<void> => {
      signOuts += 1;
      return board.stop();
    },
    clear: board.clear,
    waitsFor: board.waitsFor,
    keeps: board.keeps,
    removeAccount: (accountId: string): Promise<void> => {
      signOuts += 1;
      return board.removeAccount(accountId);
    },
    add: (
      source: ImageSource,
      note: ImageNote,
      files: readonly File[],
      at: ImagePlace,
    ): void => {
      for (const file of files) {
        lastOrder = Math.max(Date.now(), lastOrder + 1);
        const job = newJob(keeper, source, note, file, at, lastOrder);
        jobs.set(job.waiting.id, job);
        void job.held.kept.then((isKept) => {
          if (jobs.has(job.waiting.id)) change(job, { isKept });
        });
        start(job);
      }
      publish();
    },
    retry: (ids: readonly string[]): void => {
      for (const id of ids) {
        const job = jobs.get(id);
        if (job?.waiting.state !== 'failed' || !canGo(job)) continue;
        job.waiting = { ...job.waiting, state: 'waiting', problem: '' };
        start(job);
      }
      publish();
    },
    remove,
    /** States the workspaces that take no work of the person. */
    setOnlyReads: (workspaceIds: ReadonlySet<string>): void => {
      onlyReads = workspaceIds;
    },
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
      publish({ shown: new Set(board.state().shown).add(fileId) });
      return () => {
        const shown = new Set(board.state().shown);
        shown.delete(fileId);
        publish({ shown });
      };
    },
    /** Settles when no image is on its way. */
    settled: async (): Promise<void> => {
      while (lines.size > 0) await Promise.all(lines.values());
    },
    /** Shows the images that an earlier page of this account left. */
    findLeft: (source: ImageSource, accountId: string): Promise<void> => {
      const before = signOuts;
      return keeper.takeLeft(accountId, ({ image: kept, file }, held) => {
        if (signOuts !== before) {
          void held.leave();
          return;
        }
        const job = jobOf({ kept, source, file, held, state: 'failed' });
        jobs.set(kept.id, job);
        publish();
      });
    },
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
    upload: async (note, file, signal) => {
      const { uploadImage } = await import('./upload-image.ts');
      const answer = await uploadImage(store, note, file, signal);
      if (!('problem' in answer)) uploaded();
      return answer;
    },
    write: async (...input) => {
      const { writeStoredImage } = await import('./write-stored-image.ts');
      return writeStoredImage(store, ...input);
    },
  };
}
