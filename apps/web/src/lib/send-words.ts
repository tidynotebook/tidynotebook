/**
 * Sends the last words before a read of the server copy, such as an export or
 * a published page.
 *
 * Each key stays on the device until a pause, and then waits in the queue. The
 * server gives the text without these words and does not say so.
 */
import type { QueueState, WaitingWords } from '@tidynotebook/sync';
import { versionOpenNotes, type SavedNotes } from './save-open-notes.ts';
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
        readonly mutationId: string;
        readonly revisions: readonly { readonly fileId: string }[];
      };
    }[]
  >;
  readonly acceptedSaves: (
    accountId: string,
    workspaceId: string,
    mutationIds: readonly string[],
  ) => Promise<ReadonlySet<string>>;
  readonly waitingWords: (
    accountId: string,
    workspaceId: string,
    fileIds?: readonly string[],
  ) => Promise<readonly WaitingWords[]>;
  readonly subscribe: (listener: () => void) => () => void;
};

export type SendPorts = {
  readonly isOnline: () => boolean;
  /** Makes a version of the open notes of this tab. */
  readonly saveOpen: () => Promise<SavedNotes>;
  /**
   * Puts the words of closed notes in the queue. The answer names the notes
   * that another tab has open, which makes their versions.
   */
  readonly write: (
    fileIds: readonly string[],
    signal: AbortSignal,
  ) => Promise<readonly string[]>;
  readonly limitMs: number;
};

/** Writes in runs of a limited size. */
async function writeAll(
  store: WordsStore,
  place: WordsPlace,
  fileIds: readonly string[],
  signal: AbortSignal,
): Promise<readonly string[]> {
  const mayWrite = () => Promise.resolve(!signal.aborted);
  const open: string[] = [];
  let next = fileIds;
  for (;;) {
    const run = await saveWaitingWords(store, place, mayWrite, {
      fileIds: next,
    });
    open.push(...run.open);
    if (run.end !== 'more') return open;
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
  { isOnline, saveOpen, write, limitMs }: SendPorts,
): Promise<UnsentWords | null> {
  const unsent = (reason: UnsentWords['reason']): UnsentWords => ({
    reason,
    message: messageOf(reason, fileIds?.length === 1),
  });
  if (!isOnline()) return unsent('offline');

  const limit = new AbortController();
  const { signal } = limit;
  const readWords = (notes: readonly string[] | undefined) =>
    store.waitingWords(accountId, workspaceId, notes);

  /** Puts the words in the queue. Answers whether some of them cannot go. */
  const queueWords = async (): Promise<boolean> => {
    const open = await saveOpen();
    // An open note that has words now got them after its save.
    const closed = (await readWords(fileIds)).filter(
      (note) => !open.fileIds.has(note.fileId),
    );
    // In a whole workspace, these are also the words of notes in Trash.
    const isKept =
      fileIds !== undefined && closed.some((note) => !note.sendsAtStart);
    const owed = closed.flatMap(({ fileId, sendsAtStart }) =>
      sendsAtStart ? [fileId] : [],
    );
    if (owed.length === 0) return open.isRefused || isKept;
    const elsewhere = await write(owed, signal);
    if (elsewhere.length > 0)
      await waitForStore(
        store,
        async () => (await readWords(elsewhere)).length === 0,
        signal,
      );
    return open.isRefused || isKept || (await readWords(owed)).length > 0;
  };

  /**
   * Waits for the saves that the queue has now, so a person who types on does
   * not hold the export. A save can also leave the queue with no answer of the
   * server, and its words then wait in a later save or in another note.
   */
  const emptyQueue = async (): Promise<'sent' | 'late' | 'refused'> => {
    const named = fileIds === undefined ? null : new Set(fileIds);
    const saves = (await store.pending(accountId, workspaceId)).flatMap(
      ({ input }) =>
        named === null ||
        input.revisions.some(({ fileId }) => named.has(fileId))
          ? [input.mutationId]
          : [],
    );
    if (saves.length === 0) return 'sent';
    const asked = new Set(saves);
    let refused = new Set<string>();
    const isSent = async (): Promise<boolean> => {
      const left = (await store.pending(accountId, workspaceId)).filter(
        ({ input }) => asked.has(input.mutationId),
      );
      refused = new Set(left.map(({ input }) => input.mutationId));
      return left.every(({ state }) => state === 'conflict');
    };
    await waitForStore(store, isSent, signal);
    const gone = saves.filter((id) => !refused.has(id));
    const accepted = await store.acceptedSaves(accountId, workspaceId, gone);
    if (gone.some((id) => !accepted.has(id))) return 'late';
    return refused.size > 0 ? 'refused' : 'sent';
  };

  const late = unsent('late');
  const send = async (): Promise<UnsentWords | null> => {
    const isHeld = await queueWords();
    const end = await emptyQueue();
    if (end === 'late') return late;
    return isHeld || end === 'refused' ? unsent('refused') : null;
  };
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
  store: WordsStore & WordsQueue,
  place: WordsPlace,
  fileIds?: readonly string[],
): Promise<UnsentWords | null> {
  return sendWordsWith(store, place, fileIds, {
    isOnline: () => navigator.onLine,
    saveOpen: () => versionOpenNotes(fileIds),
    write: (owed, signal) => writeAll(store, place, owed, signal),
    limitMs: sendLimitMs,
  });
}
