/**
 * The document service of this deployment.
 *
 * `packages/core` states the port and never implements it. This adapter maps
 * it to `packages/note-document`, which is the one package that loads Yjs, so
 * no Yjs type reaches the domain, the transport, or a screen. The server and
 * the migration command both build the service here, so one deployment has
 * one implementation.
 */
import { setImmediate as nextTurn } from 'node:timers/promises';
import {
  applyDocumentUpdate,
  countWork,
  documentBounds,
  documentStateVector,
  encodeDocumentDelta,
  editDocumentRanges,
  observeDocument,
  observedCoverage,
  readDocumentText,
  replaceDocumentText,
  startDocument,
  writeWithin,
  type DocumentRefusal,
  type DocumentResult,
  type WorkCount,
  type WorkLimits,
  type WrittenDocument,
} from '@tidynotebook/note-document';
import {
  fail,
  ok,
  type AppliedDocument,
  type DocumentService,
  type DomainErrorCode,
  type Result,
} from '@tidynotebook/core';
import { tellLargeLoad } from './large-document-loads.ts';

/** The domain code of one refusal of the document package. */
function domainCode(refusal: DocumentRefusal): DomainErrorCode {
  if (refusal === 'malformed') return 'document_malformed';
  if (refusal === 'missing-dependency') return 'document_dependency_missing';
  if (refusal === 'unsupported-structure') return 'document_unsupported';
  // Text that is not well formed is content that the workspace cannot store,
  // so it answers with the content code that every other bad body answers.
  if (refusal === 'not-well-formed' || refusal === 'invalid-range')
    return 'invalid_content';
  if (refusal === 'too-much-work') return 'document_too_complex';
  return 'document_too_large';
}

/** The limits of work, in the unit of `countWork`. */
export const documentWorkLimits: WorkLimits = {
  total: 28_500_000,
  update: 12_000_000,
  large: 8_000_000,
  stored: 14_000_000,
  small: 250_000,
  smallItems: 1_000,
  items: 500_000,
};

/** What each operation and each item of a document adds to a tally. */
const operationWork = 2_000;
const itemWork = 20;

type Tally = { spent: number; readonly fileId?: string };

/** Adds the work of one step, and tells the log of a large document. */
function record(tally: Tally | undefined, work: WorkCount): void {
  if (tally === undefined) return;
  tally.spent += work.own + work.loads + work.items * itemWork;
  const { fileId } = tally;
  if (fileId && work.largestLoad > documentWorkLimits.large)
    tellLargeLoad({ fileId, work: work.largestLoad }, Date.now());
}

/** Runs one write of a stored document, for the answer of the port. */
function written(
  tally: Tally | undefined,
  write: () => DocumentResult<WrittenDocument>,
): Result<AppliedDocument> {
  if (tally !== undefined) tally.spent += operationWork;
  const result = writeWithin(
    {
      ...documentWorkLimits,
      onWork: (work) => {
        record(tally, work);
      },
    },
    write,
  );
  if (!result.ok) return fail(domainCode(result.refusal));
  const { document, text } = result.value;
  const state = observeDocument(document);
  if (state.byteLength > documentBounds.maxObservedBytes)
    return fail('document_too_large');
  return ok({ bytes: document, text, state });
}

/** Builds the document service of this deployment. */
export function createDocumentService(): DocumentService {
  return {
    start: (text: string) => startDocument(text),
    apply: (document, update, tally, slotsOf) =>
      written(tally, () =>
        applyDocumentUpdate(document, update, documentBounds, slotsOf),
      ),
    replaceText: (document, text, tally) =>
      written(tally, () => replaceDocumentText(document, text)),
    editRanges: (document, edits, tally) =>
      written(tally, () => editDocumentRanges(document, edits)),
    observe: (document: Uint8Array) => observeDocument(document),
    stateVector: (document: Uint8Array) => documentStateVector(document),
    delta: (document: Uint8Array, stateVector: Uint8Array) =>
      encodeDocumentDelta(document, stateVector),
    readText: (document, tally) => {
      const read = countWork({ own: 0, load: documentWorkLimits.stored }, () =>
        readDocumentText(document),
      );
      record(tally, read);
      return read.done ? ok(read.value) : fail('document_too_complex');
    },
    nextTurn: () => nextTurn(),
    covers: (observed: Uint8Array, document: Uint8Array): Result<boolean> => {
      // The epoch of both sides is the same by construction here: the caller
      // refuses a save of another generation before it asks.
      const coverage = observedCoverage(
        { epoch: 1, state: observed },
        { epoch: 1, document },
      );
      if (!coverage.ok) return fail(domainCode(coverage.refusal));
      return ok(coverage.value === 'covered');
    },
  };
}
