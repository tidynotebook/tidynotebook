/**
 * The words of closed notes that no version holds.
 *
 * Each key goes to the document of the note at once, and a version follows a
 * pause. A page that ends between the two, as in a crash, leaves words that
 * only this device holds, and only an open of the note sent them. This module
 * makes the version that the open would make.
 */
import type { WordsPlace, WordsStore } from './write-waiting-words.ts';

type Writer = typeof import('./write-waiting-words.ts');

/** How long a sign-out waits for the server before it asks. */
export const settleLimitMs = 2000;

/**
 * Puts the waiting words of the closed notes in the queue, one note after the
 * other, as `writeWaitingWords` states.
 */
export async function saveWaitingWords(
  ...args: Parameters<Writer['writeWaitingWords']>
): ReturnType<Writer['writeWaitingWords']> {
  const writer = await import('./write-waiting-words.ts');
  return writer.writeWaitingWords(...args);
}

/** Whether a save goes out, or a note holds words that can still go. */
async function isSending(
  store: WordsStore,
  { accountId, workspaceId }: WordsPlace,
): Promise<boolean> {
  // A version moves words from a note to the queue, so the queue comes last.
  const notes = await store.waitingWords(accountId, workspaceId);
  const saves = await store.pending(accountId, workspaceId);
  return (
    notes.some((note) => note.sendsAtStart) ||
    saves.some((save) => save.state !== 'conflict')
  );
}

/** Waits until `isDone`, which each change asks again, or until `signal`. */
export async function waitForStore(
  store: { readonly subscribe: (listener: () => void) => () => void },
  isDone: () => Promise<boolean>,
  signal: AbortSignal,
): Promise<void> {
  let next = Promise.withResolvers<void>();
  const wake = (): void => next.resolve();
  const stop = store.subscribe(wake);
  signal.addEventListener('abort', wake);
  try {
    while (!signal.aborted) {
      next = Promise.withResolvers<void>();
      if (await isDone()) return;
      await next.promise;
    }
  } finally {
    signal.removeEventListener('abort', wake);
    stop();
  }
}

/** Settles with the answer of `work`, or with `late` after `limitMs`. */
export async function within<T>(
  limitMs: number,
  work: Promise<T>,
  late: T,
): Promise<T> {
  const { promise: atLimit, resolve } = Promise.withResolvers<T>();
  const timer = setTimeout(() => resolve(late), limitMs);
  try {
    return await Promise.race([work, atLimit]);
  } finally {
    clearTimeout(timer);
  }
}

/** The open notes of this tab. */
export type OpenNotes = {
  readonly save: () => Promise<void>;
  /** Whether a note shows words that this device does not hold. */
  readonly unwritten: () => boolean;
  /** The images on their way, whose words follow their upload. */
  readonly images?: {
    readonly running: () => boolean;
    readonly settled: () => Promise<void>;
  };
};

/**
 * The work that a sign-out finds: `unsent` work is on this device and not on
 * the server, `unwritten` words are only on the screen, `shared` is an item of
 * another app that is in no note yet, `image` is an attached image that is not
 * in its note yet, `unkept` is one that this device cannot keep, and `unknown`
 * means that the store of this device gave no answer.
 */
export type WaitingWork =
  'none' | 'unsent' | 'unwritten' | 'shared' | 'image' | 'unkept' | 'unknown';

async function readWaitingWork(
  store: WordsStore,
  { accountId, workspaceId }: WordsPlace,
): Promise<WaitingWork> {
  const notes = await store.waitingWords(accountId, workspaceId);
  const saves = await store.pending(accountId, workspaceId);
  const kept = await store.recover(accountId, workspaceId);
  return notes.length + saves.length + kept.length > 0 ? 'unsent' : 'none';
}

/**
 * The work of this workspace that waits when the person signs out. With a
 * connection, the work goes to the server first, for `limitMs` at most. The
 * reads after that have the same limit, because a blocked store never answers.
 */
export async function findWaitingWork(
  store: WordsStore,
  place: WordsPlace,
  maySend: boolean,
  openNotes: OpenNotes,
  limitMs = settleLimitMs,
): Promise<WaitingWork> {
  const limit = new AbortController();
  const { signal } = limit;
  const send = async (): Promise<void> => {
    await openNotes.save();
    if (!maySend) return;
    const mayWrite = () => Promise.resolve(!signal.aborted);
    await saveWaitingWords(store, place, mayWrite);
    if (openNotes.images?.running() === true) {
      await openNotes.images.settled();
      await openNotes.save();
      await saveWaitingWords(store, place, mayWrite);
    }
    await waitForStore(
      store,
      async () => !(await isSending(store, place)),
      signal,
    );
  };
  // Work that did not go out stays, and the reads below find it.
  await within(
    limitMs,
    send().catch(() => {}),
    undefined,
  );
  limit.abort();
  const found = await within(
    limitMs,
    readWaitingWork(store, place).catch(() => 'unknown' as const),
    'unknown',
  );
  // No question can keep these words, so they come before the other answers.
  return openNotes.unwritten() ? 'unwritten' : found;
}
