import { createNoteIndex } from '@tidynotebook/sync';
import type {
  DeviceQuestion,
  DeviceQuestionReply,
  DeviceSearchFailed,
  DeviceSearchMessage,
  DeviceSearchOutput,
  DeviceSearchQuery,
  DeviceSearchReply,
} from './device-search-protocol.ts';

/**
 * The notes of the device stay in the worker between queries, so a query
 * posts only its text and not every note.
 */
const index = createNoteIndex();
let warming: ReturnType<typeof setTimeout> | null = null;
/** True when a query was answered before the warm up parsed every note. */
let answeredEarly = false;

/** How long one step of the warm up can hold a query back. */
const warmStepMs = 12;

/** Parses the waiting notes a step at a time, so a query waits for one step. */
function warm(): void {
  warming = null;
  const end = performance.now() + warmStepMs;
  while (index.readNext())
    if (performance.now() >= end) {
      warming = setTimeout(warm, 0);
      return;
    }
  if (answeredEarly) {
    answeredEarly = false;
    post({ type: 'warmed' });
  }
}

function post(output: DeviceSearchOutput): void {
  self.postMessage(output);
}

/** The answer of the index, before the worker adds which question it was. */
function answerOf(question: DeviceSearchQuery | DeviceQuestion) {
  switch (question.type) {
    case 'tags':
      return { type: 'tags' as const, tags: index.tags() };
    case 'list': {
      const { query, sort, limit } = question;
      return { type: 'list' as const, ...index.list(query, sort, limit) };
    }
    case 'related': {
      const notes = index.related(question.fileId, question.limit);
      return { type: 'related' as const, notes };
    }
    case 'query':
      return { type: 'hits' as const, hits: index.search(question.query) };
  }
}

/** Takes one message of the page: a change to the notes, or a query. */
export default function handleDeviceSearch(
  message: DeviceSearchMessage,
): DeviceSearchReply | DeviceQuestionReply | DeviceSearchFailed | null {
  if (message.type === 'use') {
    index.use(new Map(message.signals), message.zone);
    return null;
  }
  if (message.type === 'sync') {
    if (message.reset) index.replace(message.upserts);
    else {
      for (const fileId of message.removes) index.remove(fileId);
      for (const file of message.upserts) index.put(file);
    }
    if (warming === null) warming = setTimeout(warm, 0);
    return null;
  }
  try {
    const { id } = message;
    const reply = answerOf(message);
    const complete = index.complete();
    if (!complete) answeredEarly = true;
    return { ...reply, id, complete };
  } catch {
    // An error that leaves the worker turns the search off for the session,
    // and the next query can be a good one.
    return { type: 'failed', id: message.id };
  }
}

self.onmessage = (event: MessageEvent<DeviceSearchMessage>): void => {
  const reply = handleDeviceSearch(event.data);
  if (reply !== null) post(reply);
};
