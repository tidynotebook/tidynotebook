/**
 * Sends the last words before a read of the server copy, such as an export or
 * a published page.
 *
 * Each key stays on the device until a pause, and then waits in the queue. The
 * server gives the text without these words and does not say so.
 */
import type { QueueState, WaitingWords } from '@tidynotebook/sync';
import { hasUnwrittenWords, saveOpenNotes } from './save-open-notes.ts';
import { saveWaitingWords, waitForStore, within } from './waiting-words.ts';
import type { WordsPlace, WordsStore } from './write-waiting-words.ts';

const sendLimitMs = 10_000;

/** Why the server does not have all the words. */
export type UnsentWords = {
  /** `refused` words need the person, and the others can still go. */
  readonly reason: 'offline' | 'late' | 'refused';
  readonly message: string;
};

/** What this module reads of the store. */
export type WordsQueue = {
  readonly pending: (
    accountId: string,
    workspaceId: string,
  ) => Promise<
    readonly {
      readonly state: QueueState;
      readonly input: {
        readonly revisions: readonly { readonly fileId: string }[];
      };
    }[]
  >;
  readonly waitingWords: (
    accountId: string,
    workspaceId: string,
    fileIds?: readonly string[],
  ) => Promise<readonly WaitingWords[]>;
  readonly subscribe: (listener: () => void) => () => void;
};

export type SendPorts = {
  readonly isOnline: () => boolean;
  /** Saves the open notes. */
  readonly saveOpen: () => Promise<void>;
  /** Whether an open note shows words that this device does not hold. */
  readonly unwritten: () => boolean;
  /** Puts the words of the closed notes in the queue. */
  readonly write: (signal: AbortSignal) => Promise<void>;
  readonly limitMs: number;
};

/** Puts the words of closed notes in the queue, in runs of a limited size. */
async function writeAll(
  store: WordsStore,
  place: WordsPlace,
  fileIds: readonly string[] | undefined,
  signal: AbortSignal,
): Promise<void> {
  const mayWrite = () => Promise.resolve(!signal.aborted);
  let next = fileIds;
  for (;;) {
    const run = await saveWaitingWords(store, place, mayWrite, {
      fileIds: next,
    });
    if (run.end !== 'more') return;
    next = run.left;
  }
}

const messageOf = (reason: UnsentWords['reason'], isOne: boolean): string => {
  if (reason === 'offline')
    return 'You are offline, and the server does not have your last words. Connect, then try again.';
  if (reason === 'late')
    return 'The server does not have your last words yet. Try again in a moment.';
  return isOne
    ? 'The server does not have all the words of this note. Open the note to see why, then try again.'
    : 'The server does not have all the words of these notes. Look at Needs attention, then try again.';
};

/** The rule of {@link sendWords}, with the page and the clock as `ports`. */
export async function sendWordsWith(
  store: WordsQueue,
  { accountId, workspaceId }: WordsPlace,
  fileIds: readonly string[] | undefined,
  { isOnline, saveOpen, unwritten, write, limitMs }: SendPorts,
): Promise<UnsentWords | null> {
  const unsent = (reason: UnsentWords['reason']): UnsentWords => ({
    reason,
    message: messageOf(reason, fileIds?.length === 1),
  });
  if (!isOnline()) return unsent('offline');

  const named = fileIds === undefined ? null : new Set(fileIds);
  let isRefused = false;
  const isSent = async (): Promise<boolean> => {
    // A version moves words from a note to the queue, so the queue comes last.
    const notes = await store.waitingWords(accountId, workspaceId, fileIds);
    const saves = (await store.pending(accountId, workspaceId)).filter(
      ({ input }) =>
        named === null ||
        input.revisions.some(({ fileId }) => named.has(fileId)),
    );
    // In a whole workspace, these are also the words of notes in Trash.
    isRefused =
      (named !== null && notes.some((note) => !note.sendsAtStart)) ||
      saves.some((save) => save.state === 'conflict');
    return (
      notes.every((note) => !note.sendsAtStart) &&
      saves.every((save) => save.state === 'conflict')
    );
  };
  const limit = new AbortController();
  const send = async (): Promise<UnsentWords | null> => {
    await saveOpen();
    if (unwritten()) return unsent('refused');
    await write(limit.signal);
    await waitForStore(store, isSent, limit.signal);
    return isRefused ? unsent('refused') : null;
  };
  const late = unsent('late');
  const answer = await within(
    limitMs,
    send().catch(() => late),
    late,
  );
  limit.abort();
  return answer === late && !isOnline() ? unsent('offline') : answer;
}

/**
 * Sends the words of `fileIds`, or of the whole workspace, and waits for the
 * server. The answer is `null` when the server has them all.
 */
export function sendWords(
  store: WordsStore,
  place: WordsPlace,
  fileIds?: readonly string[],
): Promise<UnsentWords | null> {
  return sendWordsWith(store, place, fileIds, {
    isOnline: () => navigator.onLine,
    saveOpen: saveOpenNotes,
    unwritten: hasUnwrittenWords,
    write: (signal) => writeAll(store, place, fileIds, signal),
    limitMs: sendLimitMs,
  });
}
