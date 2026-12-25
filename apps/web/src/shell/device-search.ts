import type { SearchHit } from '@tidynotebook/core';
import type {
  LocalChange,
  LocalSearchFile,
  NoteIndex,
  NoteList,
  NoteSort,
  NoteUse,
  RelatedNote,
  TagNotes,
} from '@tidynotebook/sync';
import {
  datesDiffer,
  staleness,
  type DeviceQuestion,
  type DeviceQuestionReply,
  type DeviceSearchMessage,
  type DeviceSearchOutput,
} from './device-search-protocol.ts';
import DeviceSearchWorker from './device-search-worker.ts?worker';

/**
 * The search of this device: a worker that holds the notes of one workspace.
 *
 * The page keeps no text of a note. It listens to the committed changes of
 * the device and, when the palette opens or while it is open, reads only
 * the notes that they changed; only a change with no note, or a reset,
 * reads every note.
 * A query then posts its text alone, so a keystroke copies no note between
 * the threads and reads nothing from storage.
 */

/** The notes of one workspace, as the device store gives them. */
export type DeviceNotes = {
  readonly key: string;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly subscribe: (listener: (change: LocalChange) => void) => () => void;
  /**
   * Every searchable note, or the searchable notes of `fileIds`, with the
   * current drafts applied.
   */
  readonly read: (
    fileIds?: readonly string[],
  ) => Promise<readonly LocalSearchFile[]>;
};

type Held = {
  readonly source: DeviceNotes;
  unsubscribe: () => void;
  /** True when every note is stale, such as before the first read. */
  all: boolean;
  /** The notes that changed since the worker took them. */
  changed: Set<string>;
  /** The index of the page search with no worker, of this account. */
  pageIndex: NoteIndex | null;
  /** True while the page parses the notes of its index. */
  pageReads: boolean;
  /**
   * The version of each note that the search read, so it can answer for these
   * alone.
   */
  readonly notes: Map<string, string>;
};

let held: Held | null = null;
const noUse: NoteUse = { signals: new Map(), zone: null };
/** The last use that the page told, and the one that the search took. */
let use = noUse;
let given = noUse;
let worker: Worker | null = null;
/** A worker that failed once stays off for the session. */
let workerFailed = false;
let ready: Promise<void> = Promise.resolve();
let nextId = 0;

/** One query that waits for the worker to answer the query before it. */
type Queued = {
  readonly query: string;
  readonly signal: AbortSignal;
  readonly resolve: (answer: FoundHits) => void;
  readonly reject: (error: unknown) => void;
};

/**
 * The worker answers one query at a time, so the page keeps one query in
 * flight and only the latest of the keys that came during it.
 */
let inFlight = false;
let queued: Queued | null = null;

/** A query that a later query replaced before it reached the worker. */
class Superseded extends Error {}

/** A query that the worker could not answer. The next one can work. */
class QueryFailed extends Error {}

const waiting = new Map<
  number,
  {
    readonly resolve: (answer: FoundHits) => void;
    readonly reject: (error: Error) => void;
  }
>();

/** The hits of one query, and false in `complete` when a hit can lack. */
type FoundHits = {
  readonly hits: readonly SearchHit[];
  readonly complete: boolean;
};

/** The questions apart from a query that wait for the worker. */
const waitingAsks = new Map<
  number,
  {
    readonly resolve: (reply: DeviceQuestionReply) => void;
    readonly reject: (error: Error) => void;
  }
>();

/** What an answer about the notes of this device says beside the answer. */
type FromDevice = {
  /** False when the warm up had not parsed every note, so a part can lack. */
  readonly complete: boolean;
  /** The version of each note that the search holds. */
  readonly holds: ReadonlyMap<string, string>;
};

export type DeviceTags = FromDevice & { readonly tags: readonly TagNotes[] };
export type DeviceList = FromDevice & NoteList;
export type DeviceRelated = FromDevice & {
  readonly notes: readonly RelatedNote[];
};

export type DeviceAnswer = FoundHits & {
  /**
   * The version of each note that the search holds. A complete answer decides
   * alone whether this version matches, also for words that no save sent.
   */
  readonly holds: ReadonlyMap<string, string>;
};

const staleListeners = new Set<() => void>();
let staleCount = 0;

function announceStale(): void {
  staleCount += 1;
  for (const listener of [...staleListeners]) listener();
}

/**
 * How many times an answer went out of date, so a caller that subscribes
 * late sees a change that it missed.
 */
export function deviceSearchStaleCount(): number {
  return staleCount;
}

/**
 * Calls `listener` when an earlier answer is out of date: the worker parsed
 * every note after an answer that could skip one, the worker failed and the
 * page searches without it, or a note changed while a caller listens and the
 * worker took the change. The caller then searches again. While a caller
 * listens, such as an open palette, a change of a note reaches the worker at
 * once and not at the next open.
 */
export function onDeviceSearchStale(listener: () => void): () => void {
  staleListeners.add(listener);
  return () => staleListeners.delete(listener);
}

function stopWorker(): void {
  worker?.terminate();
  worker = null;
  const error = new Error('The search worker stopped.');
  const next = queued;
  queued = null;
  inFlight = false;
  next?.reject(error);
  for (const entry of waiting.values()) entry.reject(error);
  waiting.clear();
  for (const entry of waitingAsks.values()) entry.reject(error);
  waitingAsks.clear();
}

/** Sends one query to the worker, and the queued one after its answer. */
function send(query: Queued): void {
  const id = (nextId += 1);
  const settle = (): void => {
    waiting.delete(id);
    inFlight = false;
    const next = queued;
    queued = null;
    if (next === null) return;
    if (next.signal.aborted) next.reject(next.signal.reason);
    else send(next);
  };
  waiting.set(id, {
    resolve: (answer) => {
      settle();
      query.resolve(answer);
    },
    reject: (error) => {
      settle();
      query.reject(error);
    },
  });
  inFlight = true;
  if (!post({ type: 'query', id, query: query.query })) {
    settle();
    query.reject(new Error('The search worker holds no note.'));
  }
}

/** Posts to the worker, or returns false when no worker can run. */
function post(message: DeviceSearchMessage): boolean {
  if (workerFailed) return false;
  if (worker === null) {
    // A new worker holds no note. Only a replace of every note starts one,
    // and the next prepare reads every note for it.
    if (message.type !== 'sync' || !message.reset) {
      if (held !== null) held.all = true;
      return false;
    }
    worker = new DeviceSearchWorker();
    worker.onmessage = (event: MessageEvent<DeviceSearchOutput>) => {
      if (event.data.type === 'warmed') {
        announceStale();
        return;
      }
      const { id } = event.data;
      if (event.data.type !== 'failed' && event.data.type !== 'hits') {
        waitingAsks.get(id)?.resolve(event.data);
        waitingAsks.delete(id);
        return;
      }
      if (event.data.type === 'failed') {
        waiting.get(id)?.reject(new QueryFailed());
        waitingAsks.get(id)?.reject(new QueryFailed());
        waitingAsks.delete(id);
        return;
      }
      waiting.get(id)?.resolve({
        hits: event.data.hits,
        complete: event.data.complete,
      });
    };
    const fail = (): void => {
      workerFailed = true;
      stopWorker();
      announceStale();
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
  }
  worker.postMessage(message);
  return true;
}

/** Counts the closes, so a prepare queued before a close does not run. */
let generation = 0;

function forget(): void {
  held?.unsubscribe();
  held = null;
  stopWorker();
}

/**
 * Stops the search of the device and forgets its notes, as a sign out does.
 * A read still on its way then posts nothing, and the next prepare does not
 * wait for it.
 */
export function closeDeviceSearch(): void {
  generation += 1;
  forget();
  use = noUse;
  given = noUse;
  ready = Promise.resolve();
}

/** How long a change waits for the changes of the same burst. */
const refreshDelayMs = 100;

/** Starts to follow the notes of one workspace, and drops any other. */
function follow(source: DeviceNotes): Held {
  if (held !== null && held.source.key === source.key) return held;
  // This runs inside a prepare, so it keeps `ready`: a query waits for the
  // replace that this prepare posts.
  forget();
  const state: Held = {
    source,
    unsubscribe: () => {},
    all: true,
    changed: new Set(),
    pageIndex: null,
    pageReads: false,
    notes: new Map(),
  };
  let refresh: ReturnType<typeof setTimeout> | null = null;
  state.unsubscribe = source.subscribe((change) => {
    if (
      change.accountId !== source.accountId ||
      (change.workspaceId !== source.workspaceId && change.kind !== 'reset')
    )
      return;
    const made = staleness(change);
    if (made === 'none') return;
    if (made === 'all') state.all = true;
    else if (change.fileId !== null) state.changed.add(change.fileId);
    // An open palette takes the change now: one refresh for a burst of
    // changes, such as the keys of an editor in another tab.
    if (staleListeners.size === 0 || refresh !== null) return;
    refresh = setTimeout(() => {
      refresh = null;
      if (held !== state || staleListeners.size === 0) return;
      prepare(state.source, state).then(
        () => {
          if (held === state) announceStale();
        },
        () => {},
      );
    }, refreshDelayMs);
  });
  held = state;
  return state;
}

/**
 * Brings the notes of the worker up to date with the notes of the device.
 *
 * It reads only the notes that a change of the device touched since the
 * last call, so an open after no change reads nothing and an open after an
 * edit or a save reads that note alone.
 */
export function prepareDeviceSearch(source: DeviceNotes): Promise<void> {
  return prepare(source, null);
}

/**
 * One prepare step. A refresh passes the state that it serves: when its turn
 * comes after a prepare of another workspace, it does not take that
 * workspace back.
 */
function prepare(source: DeviceNotes, owner: Held | null): Promise<void> {
  const asked = generation;
  const step = ready.then(async () => {
    if (generation !== asked || (owner !== null && held !== owner)) return;
    const state = follow(source);
    if (workerFailed || (!state.all && state.changed.size === 0)) return;
    const all = state.all;
    const changed = [...state.changed];
    state.all = false;
    state.changed = new Set();
    // A close, or a switch to another workspace, during a read drops the
    // notes of that read, so they never reach a later worker.
    try {
      if (all) {
        const upserts = await source.read();
        if (held !== state) return;
        state.notes.clear();
        for (const file of upserts)
          state.notes.set(file.fileId, file.revisionId);
        post({ type: 'sync', reset: true, upserts, removes: [] });
        return;
      }
      const files = await source.read(changed);
      if (held !== state) return;
      for (const fileId of changed) state.notes.delete(fileId);
      for (const file of files) state.notes.set(file.fileId, file.revisionId);
      if (
        !post({
          type: 'sync',
          reset: false,
          upserts: files,
          removes: changed.filter((fileId) => !state.notes.has(fileId)),
        })
      )
        state.all = true;
    } catch (failure) {
      if (held !== state) return;
      if (all) state.all = true;
      else for (const fileId of changed) state.changed.add(fileId);
      throw failure;
    }
  });
  ready = step.catch(() => {});
  return step;
}

/**
 * Gives the search what the device knows of the use of the notes, so a note
 * that a person changed or opened lately comes before one that matches alike.
 * The dates of the notes can come after a query, and a filter such as
 * `after:today` reads them, so a change of a date makes the answers stale.
 */
export function rankDeviceSearchBy(known: NoteUse): void {
  use = known;
  void ready.then(() => {
    if (use !== known) return;
    const differ = datesDiffer(given, known);
    given = known;
    if (worker !== null)
      post({ type: 'use', signals: [...known.signals], zone: known.zone });
    if (differ) announceStale();
  });
}

/** Searches the notes that the last `prepareDeviceSearch` gave. */
export async function searchDevice(
  query: string,
  signal: AbortSignal,
): Promise<DeviceAnswer> {
  await ready;
  signal.throwIfAborted();
  const state = held;
  if (state === null) return { hits: [], complete: true, holds: new Map() };
  const holds = state.notes;
  if (!workerFailed)
    try {
      const found = await new Promise<FoundHits>((resolve, reject) => {
        const entry: Queued = { query, signal, resolve, reject };
        if (!inFlight) {
          send(entry);
          return;
        }
        queued?.reject(new Superseded());
        queued = entry;
        signal.addEventListener(
          'abort',
          () => {
            if (queued !== entry) return;
            queued = null;
            reject(signal.reason);
          },
          { once: true },
        );
      });
      return { ...found, holds };
    } catch (failure) {
      if (failure instanceof Superseded || failure instanceof QueryFailed)
        throw failure;
      signal.throwIfAborted();
    }
  const index = await pageIndexOf(state);
  signal.throwIfAborted();
  if (index === null) return { hits: [], complete: true, holds };
  index.use(use.signals, use.zone);
  const hits = index.search(query);
  const complete = index.complete();
  if (!complete) readOnPage(state, index);
  return { hits, complete, holds };
}

/** Asks the worker one question that no later question replaces. */
function ask(question: DeviceQuestion): Promise<DeviceQuestionReply> {
  return new Promise((resolve, reject) => {
    waitingAsks.set(question.id, { resolve, reject });
    if (post(question)) return;
    waitingAsks.delete(question.id);
    reject(new Error('The search worker holds no note.'));
  });
}

/**
 * The answer to one question, from the notes that the last
 * `prepareDeviceSearch` gave. With no worker the page reads its own index.
 */
async function answerOf<Answer extends object>(
  question: (id: number) => DeviceQuestion,
  /** The answer in a reply of the worker, or `null` for another reply. */
  ofReply: (reply: DeviceQuestionReply) => Answer | null,
  ofIndex: (index: NoteIndex) => Answer,
  nothing: Answer,
): Promise<Answer & FromDevice> {
  await ready;
  const state = held;
  if (state === null) return { ...nothing, complete: true, holds: new Map() };
  const holds = state.notes;
  if (!workerFailed)
    try {
      const reply = await ask(question((nextId += 1)));
      const answer = ofReply(reply);
      if (answer !== null)
        return { ...answer, complete: reply.complete, holds };
    } catch (failure) {
      if (failure instanceof QueryFailed) throw failure;
    }
  const index = await pageIndexOf(state);
  if (index === null) return { ...nothing, complete: true, holds };
  index.use(use.signals, use.zone);
  const answer = ofIndex(index);
  const complete = index.complete();
  if (!complete) readOnPage(state, index);
  return { ...answer, complete, holds };
}

/** The first notes of all that match a query, with each place that matches. */
export const listDevice = (
  query: string,
  sort: NoteSort,
  limit: number,
): Promise<DeviceList> =>
  answerOf<NoteList>(
    (id) => ({ type: 'list', id, query, sort, limit }),
    (reply) => (reply.type === 'list' ? reply : null),
    (index) => index.list(query, sort, limit),
    { total: 0, notes: [] },
  );

/** The notes that share words, tags or links with one note. */
export const relatedOnDevice = (
  fileId: string,
  limit: number,
): Promise<DeviceRelated> =>
  answerOf<Pick<DeviceRelated, 'notes'>>(
    (id) => ({ type: 'related', id, fileId, limit }),
    (reply) => (reply.type === 'related' ? reply : null),
    (index) => ({ notes: index.related(fileId, limit) }),
    { notes: [] },
  );

/** The tags of the notes. */
export const deviceTags = (): Promise<DeviceTags> =>
  answerOf<Pick<DeviceTags, 'tags'>>(
    (id) => ({ type: 'tags', id }),
    (reply) => (reply.type === 'tags' ? reply : null),
    (index) => ({ tags: index.tags() }),
    { tags: [] },
  );

/**
 * The index of the page with the notes of now, or `null` after a close.
 *
 * With no worker the page searches on its own thread: it reads the notes for
 * the query and parses a bounded number of them, into an index of this
 * account that a close drops.
 */
async function pageIndexOf(state: Held): Promise<NoteIndex | null> {
  const [{ createNoteIndex }, files] = await Promise.all([
    import('./device-search-local.ts'),
    state.source.read(),
  ]);
  if (held !== state) return null;
  state.notes.clear();
  for (const file of files) state.notes.set(file.fileId, file.revisionId);
  state.pageIndex ??= createNoteIndex();
  state.pageIndex.replace(files);
  return state.pageIndex;
}

/** How long one step on the thread of the page can take, and its rest. */
const pageStepMs = 8;
const pageRestMs = 24;

/** Parses the notes that wait, in short steps that keep the page quick. */
function readOnPage(state: Held, index: NoteIndex): void {
  if (state.pageReads) return;
  state.pageReads = true;
  const step = (): void => {
    if (held !== state) return;
    const end = performance.now() + pageStepMs;
    while (index.readNext())
      if (performance.now() >= end) {
        setTimeout(step, pageRestMs);
        return;
      }
    state.pageReads = false;
    announceStale();
  };
  setTimeout(step, pageRestMs);
}
