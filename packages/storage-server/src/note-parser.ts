/**
 * The parse of a large note in a worker thread, so that the main thread can
 * answer other requests at the same time. The worker runs the same functions
 * and gives the same result or the same refusal. A small note parses on the
 * main thread.
 *
 * The caller waits for the result, so a row of the index still commits with
 * the revision it belongs to. A worker that fails refuses the save, and never
 * leaves an old or a partial row.
 */
import process from 'node:process';
import { parentPort, Worker, workerData } from 'node:worker_threads';
import { OperationalError } from '@tidynotebook/core';
import {
  extractTags,
  type LegacyReferenceMap,
  MarkdownLimitError,
  type MarkdownLimitReason,
  migrateLegacyReferences,
  parseMarkdown,
  type PortableMigration,
  prepareLegacyReferenceMigration,
  type ReferenceRewrite,
  type RelativeReference,
  relativeReferences,
  renameTag,
  rewriteRelativeReferences,
  type Tag,
  tagKey,
  type TagRename as TagTextRename,
} from '@tidynotebook/markdown';
import { indexedTags } from './note-tags.ts';
import { searchableNote } from './search-text.ts';

/** The length from which the worker parses a note. */
export const workerNoteLength = 16 * 1024;

/**
 * A parse past this time ends its worker, and the save fails. A computer with
 * a small share of a processor can need minutes for a correct note.
 */
const parseDeadlineMs = 10 * 60_000;

/**
 * An idle worker holds the memory of its notes, so it ends after this time. A
 * server then starts a new worker at once, because the start takes longer than
 * the parse of an ordinary note.
 */
const idleMs = 30_000;

const workerName = 'note-parser';

type SearchableNote = ReturnType<typeof searchableNote>;

type NoteRequest =
  | { readonly kind: 'check'; readonly text: string }
  | { readonly kind: 'tags'; readonly text: string }
  | {
      readonly kind: 'rename';
      readonly text: string;
      readonly from: string;
      readonly to: string;
    }
  | { readonly kind: 'search'; readonly text: string; readonly path: string }
  | {
      readonly kind: 'references';
      readonly text: string;
      readonly path: string;
    }
  | {
      readonly kind: 'rewrite';
      readonly text: string;
      readonly path: string;
      readonly movedPaths: ReadonlyMap<string, string>;
      readonly nextPath: string | undefined;
    }
  | { readonly kind: 'old-links'; readonly text: string; readonly path: string }
  | {
      readonly kind: 'update-old-links';
      readonly text: string;
      readonly path: string;
      readonly targets: LegacyReferenceMap;
    };

/** The notes and the attachments that the links of version 0.1.0 name. */
export type OldLinks = {
  readonly noteIds: readonly string[];
  readonly attachmentIds: readonly string[];
};

type NoteResult = {
  readonly searchable?: SearchableNote;
  readonly tags?: readonly Tag[];
  readonly renamed?: TagTextRename;
  readonly rewrite?: ReferenceRewrite;
  readonly references?: readonly RelativeReference[];
  readonly oldLinks?: OldLinks;
  readonly updated?: PortableMigration;
};

type NoteAnswer =
  | { readonly result: NoteResult }
  | {
      readonly refusal: {
        readonly reason: MarkdownLimitReason;
        readonly limit: number;
        readonly actual: number;
      };
    }
  | { readonly failure: NoteParserFault };

/** Why the worker gave no result for a note. */
export type NoteParserFault =
  'start' | 'exit' | 'deadline' | 'memory' | 'error';

let report: ((fault: NoteParserFault) => void) | null = null;

/**
 * Sets the one observer of the faults of the worker, or `null` for none. A
 * fault never carries the text or the path of a note.
 */
export function setNoteParserObserver(
  observer: ((fault: NoteParserFault) => void) | null,
): void {
  report = observer;
}

function parse(request: NoteRequest): NoteResult {
  switch (request.kind) {
    case 'check':
      parseMarkdown(request.text);
      return {};
    case 'tags':
      return { tags: indexedTags(extractTags(request.text)) };
    case 'rename':
      return {
        renamed: renameTag(
          request.text,
          { name: request.from, key: tagKey(request.from) },
          { name: request.to, key: tagKey(request.to) },
        ),
      };
    case 'search':
      return { searchable: searchableNote(request.text, request.path) };
    case 'references':
      return { references: relativeReferences(request.text, request.path) };
    case 'rewrite':
      return {
        rewrite: rewriteRelativeReferences(
          request.text,
          request.path,
          request.movedPaths,
          request.nextPath,
        ),
      };
    case 'old-links': {
      const found = prepareLegacyReferenceMigration(request.text, request.path);
      return {
        oldLinks: {
          noteIds: [...found.noteIds],
          attachmentIds: [...found.attachmentIds],
        },
      };
    }
    case 'update-old-links':
      return {
        updated: migrateLegacyReferences(
          request.text,
          request.path,
          request.targets,
        ),
      };
  }
}

/** A thrown error loses its class between threads, so the answer names it. */
function answerOf(request: NoteRequest): NoteAnswer {
  try {
    return { result: parse(request) };
  } catch (error) {
    if (error instanceof MarkdownLimitError) {
      const { reason, limit, actual } = error;
      return { refusal: { reason, limit, actual } };
    }
    return { failure: 'error' };
  }
}

const port = parentPort;
if (port && workerData === workerName)
  port.on('message', (request: NoteRequest) => {
    port.postMessage(answerOf(request));
  });

let worker: Worker | null = null;
let idle: NodeJS.Timeout | undefined;
let queue: Promise<unknown> = Promise.resolve();
let waiting = 0;
let keepReady = false;

function startWorker(): Worker {
  const started = new Worker(new URL(import.meta.url), {
    workerData: workerName,
    // The worker must not run the telemetry preload of the main thread.
    execArgv: process.execArgv.filter(
      (argument) =>
        argument.startsWith('--conditions=') ||
        argument === '--enable-source-maps',
    ),
  });
  started.once('exit', () => {
    if (worker === started) worker = null;
  });
  // The listener keeps a fault between two notes from ending the process.
  started.on('error', () => undefined);
  // Only a note holds the process open, not the worker that waits for one.
  started.unref();
  return started;
}

/** Ends the worker. The next note starts a new one and never waits for the end. */
function endWorker(): void {
  const ended = worker;
  worker = null;
  void ended?.terminate();
}

/**
 * Starts a worker before a note needs it. A computer at its limit of threads
 * can refuse the start, also because the last worker still ends. The next note
 * then tries again.
 */
function prepareWorker(): void {
  try {
    worker ??= startWorker();
  } catch {
    report?.('start');
  }
}

/** Starts the worker, and keeps one ready between the notes. */
export function startNoteParser(): void {
  keepReady = true;
  prepareWorker();
}

/** Ends the worker. A note that still arrives starts one for itself. */
export function stopNoteParser(): void {
  keepReady = false;
  clearTimeout(idle);
  if (waiting === 0) endWorker();
}

function endIdleWorker(): void {
  endWorker();
  if (keepReady) prepareWorker();
}

function unavailable(fault: NoteParserFault): OperationalError {
  report?.(fault);
  return new OperationalError(
    'unavailable',
    `Tidy Notebook: the note parser failed (${fault}).`,
  );
}

async function askWorker(request: NoteRequest): Promise<NoteResult> {
  let asked: Worker;
  try {
    asked = worker ??= startWorker();
  } catch {
    throw unavailable('start');
  }
  const answer = Promise.withResolvers<NoteAnswer>();
  let fault: NoteParserFault = 'exit';
  const faulted = (error: unknown) => {
    const memory =
      error instanceof Error &&
      'code' in error &&
      error.code === 'ERR_WORKER_OUT_OF_MEMORY';
    fault = memory ? 'memory' : 'error';
  };
  const exited = () => {
    answer.resolve({ failure: fault });
  };
  asked.ref();
  asked.once('message', answer.resolve);
  asked.once('error', faulted);
  asked.once('exit', exited);
  const deadline = setTimeout(() => {
    fault = 'deadline';
    endWorker();
  }, parseDeadlineMs);
  try {
    asked.postMessage(request);
    const settled = await answer.promise;
    if ('result' in settled) return settled.result;
    if ('refusal' in settled) {
      const { reason, limit, actual } = settled.refusal;
      throw new MarkdownLimitError(reason, limit, actual);
    }
    throw unavailable(settled.failure);
  } finally {
    clearTimeout(deadline);
    asked.off('message', answer.resolve);
    asked.off('error', faulted);
    asked.off('exit', exited);
    asked.unref();
  }
}

/**
 * Parses one note, and a large one in the worker after the notes before it.
 * With `worker` as the place, a small note also goes to the worker.
 */
async function parseNote(
  request: NoteRequest,
  place: 'length' | 'worker' = 'length',
): Promise<NoteResult> {
  if (place === 'length' && request.text.length < workerNoteLength)
    return parse(request);
  clearTimeout(idle);
  waiting += 1;
  const turn = queue.then(() => askWorker(request));
  queue = turn.catch(() => undefined);
  try {
    return await turn;
  } finally {
    waiting -= 1;
    if (waiting === 0) idle = setTimeout(endIdleWorker, idleMs).unref();
  }
}

/** Refuses a note over the limits of the grammar with `MarkdownLimitError`. */
export async function checkNote(text: string): Promise<void> {
  await parseNote({ kind: 'check', text });
}

/** {@link searchableNote}, with a large note in the worker. */
export async function parseSearchableNote(
  text: string,
  path: string,
  place?: 'worker',
): Promise<SearchableNote> {
  const { searchable } = await parseNote({ kind: 'search', text, path }, place);
  if (searchable === undefined)
    throw new Error('Tidy Notebook: the note parser gave no search text.');
  return searchable;
}

/** The tags of a note, in the worker for a note of any length. */
export async function readNoteTags(text: string): Promise<readonly Tag[]> {
  const { tags } = await parseNote({ kind: 'tags', text }, 'worker');
  if (tags === undefined)
    throw new Error('Tidy Notebook: the note parser gave no tags.');
  return tags;
}

/** `renameTag` by the names, in the worker for a note of any length. */
export async function renameTagInText(
  text: string,
  from: string,
  to: string,
): Promise<TagTextRename> {
  const { renamed } = await parseNote(
    { kind: 'rename', text, from, to },
    'worker',
  );
  if (renamed === undefined)
    throw new Error('Tidy Notebook: the note parser gave no renamed text.');
  return renamed;
}

/** `relativeReferences`, in the worker for a note of any length. */
export async function readReferences(
  text: string,
  path: string,
): Promise<readonly RelativeReference[]> {
  const { references } = await parseNote(
    { kind: 'references', text, path },
    'worker',
  );
  if (references === undefined)
    throw new Error('Tidy Notebook: the note parser gave no references.');
  return references;
}

/** The targets of the links of version 0.1.0, read in the worker. */
export async function readOldLinks(
  text: string,
  path: string,
): Promise<OldLinks> {
  const { oldLinks } = await parseNote(
    { kind: 'old-links', text, path },
    'worker',
  );
  if (oldLinks === undefined)
    throw new Error('Tidy Notebook: the note parser gave no old links.');
  return oldLinks;
}

/** `migrateLegacyReferences`, in the worker for a note of any length. */
export async function updateOldLinks(
  text: string,
  path: string,
  targets: LegacyReferenceMap,
): Promise<PortableMigration> {
  const { updated } = await parseNote(
    { kind: 'update-old-links', text, path, targets },
    'worker',
  );
  if (updated === undefined)
    throw new Error('Tidy Notebook: the note parser gave no new links.');
  return updated;
}

/** `rewriteRelativeReferences`, with a large note in the worker. */
export async function rewriteMovedReferences(
  text: string,
  path: string,
  movedPaths: ReadonlyMap<string, string>,
  nextPath?: string,
): Promise<ReferenceRewrite> {
  const { rewrite } = await parseNote({
    kind: 'rewrite',
    text,
    path,
    movedPaths,
    nextPath,
  });
  if (rewrite === undefined)
    throw new Error('Tidy Notebook: the note parser gave no rewrite.');
  return rewrite;
}
