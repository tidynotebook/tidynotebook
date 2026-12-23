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
import {
  MarkdownLimitError,
  type MarkdownLimitReason,
  parseMarkdown,
  type ReferenceRewrite,
  rewriteRelativeReferences,
} from '@tidynotebook/markdown';
import { searchableNote } from './search-text.ts';

/** The length from which the worker parses a note. */
export const workerNoteLength = 16 * 1024;

/** A parse past this time ends its worker, and the save fails. */
const parseDeadlineMs = 60_000;

/** An idle worker holds the memory of its notes, so it ends after this time. */
const idleMs = 30_000;

const workerName = 'note-parser';

type SearchableNote = ReturnType<typeof searchableNote>;

type NoteRequest =
  | { readonly kind: 'check'; readonly text: string }
  | { readonly kind: 'search'; readonly text: string; readonly path: string }
  | {
      readonly kind: 'rewrite';
      readonly text: string;
      readonly path: string;
      readonly movedPaths: ReadonlyMap<string, string>;
    };

type NoteResult = {
  readonly searchable?: SearchableNote;
  readonly rewrite?: ReferenceRewrite;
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
  | { readonly failure: string };

function parse(request: NoteRequest): NoteResult {
  switch (request.kind) {
    case 'check':
      parseMarkdown(request.text);
      return {};
    case 'search':
      return { searchable: searchableNote(request.text, request.path) };
    case 'rewrite':
      return {
        rewrite: rewriteRelativeReferences(
          request.text,
          request.path,
          request.movedPaths,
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
    return { failure: error instanceof Error ? error.name : 'unknown' };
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
  return started;
}

async function askWorker(request: NoteRequest): Promise<NoteResult> {
  const asked = (worker ??= startWorker());
  const answer = Promise.withResolvers<NoteAnswer>();
  const failed = () => {
    answer.reject(new Error('Tidy Notebook: the note parser stopped.'));
  };
  asked.ref();
  asked.once('message', answer.resolve);
  asked.once('exit', failed);
  const deadline = setTimeout(() => void asked.terminate(), parseDeadlineMs);
  try {
    asked.postMessage(request);
    const settled = await answer.promise;
    if ('result' in settled) return settled.result;
    if ('refusal' in settled) {
      const { reason, limit, actual } = settled.refusal;
      throw new MarkdownLimitError(reason, limit, actual);
    }
    throw new Error(
      `Tidy Notebook: the note parser failed with ${settled.failure}.`,
    );
  } finally {
    clearTimeout(deadline);
    asked.off('message', answer.resolve);
    asked.off('exit', failed);
    asked.unref();
  }
}

/** Parses one note, and a large one in the worker after the notes before it. */
async function parseNote(request: NoteRequest): Promise<NoteResult> {
  if (request.text.length < workerNoteLength) return parse(request);
  clearTimeout(idle);
  waiting += 1;
  const turn = queue.then(() => askWorker(request));
  queue = turn.catch(() => undefined);
  try {
    return await turn;
  } finally {
    waiting -= 1;
    if (waiting === 0)
      idle = setTimeout(() => void worker?.terminate(), idleMs).unref();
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
): Promise<SearchableNote> {
  const { searchable } = await parseNote({ kind: 'search', text, path });
  if (searchable === undefined)
    throw new Error('Tidy Notebook: the note parser gave no search text.');
  return searchable;
}

/** `rewriteRelativeReferences`, with a large note in the worker. */
export async function rewriteMovedReferences(
  text: string,
  path: string,
  movedPaths: ReadonlyMap<string, string>,
): Promise<ReferenceRewrite> {
  const { rewrite } = await parseNote({
    kind: 'rewrite',
    text,
    path,
    movedPaths,
  });
  if (rewrite === undefined)
    throw new Error('Tidy Notebook: the note parser gave no rewrite.');
  return rewrite;
}
