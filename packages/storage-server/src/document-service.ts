/**
 * The document service of this deployment.
 *
 * `packages/core` states the port and never implements it. This adapter maps
 * it to `packages/note-document`, which is the one package that loads Yjs, so
 * no Yjs type reaches the domain, the transport, or a screen. The server and
 * the migration command both build the service here, so one deployment has
 * one implementation.
 */
import {
  countWork,
  documentStateVector,
  encodeDocumentDelta,
  editDocumentRanges,
  keepWrittenCharacter,
  observeDocument,
  observedCoverage,
  readDocumentText,
  replaceDocumentText,
  saveUpdateWithin,
  startDocument,
  type AppliedDocument as WrittenDocument,
  type DocumentRefusal,
  type DocumentResult,
  type WorkLimits,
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

/**
 * The work that a save and a stored note may need. Several devices that write
 * in one note for a whole day without a connection need less than a quarter of
 * `update` when they join.
 */
export const documentWorkLimits: WorkLimits = {
  update: 8_000_000,
  stored: 16_000_000,
  small: 250_000,
};

/**
 * The work that a text of the workspace may need. It loads the stored document
 * one or two times, and its own changes have a limit already.
 */
const writtenWork = 2 * documentWorkLimits.stored + documentWorkLimits.update;

type Tally = { spent: number; readonly fileId?: string };

function tellLoad(tally: Tally | undefined, work: number): void {
  if (tally?.fileId !== undefined && work > documentWorkLimits.update)
    tellLargeLoad({ fileId: tally.fileId, work }, Date.now());
}

/** Runs one operation within `limit`, and adds what it needed to the tally. */
function within<T>(
  limit: number,
  tally: Tally | undefined,
  run: () => T,
): T | null {
  const counted = countWork(limit, run);
  if (tally !== undefined) tally.spent += counted.work;
  return counted.done ? counted.value : null;
}

/** The answer of the port for one write, or for one that passed its limit. */
function answered(
  result: DocumentResult<WrittenDocument> | null,
): Result<AppliedDocument> {
  if (result === null) return fail('document_too_complex');
  if (!result.ok) return fail(domainCode(result.refusal));
  const { document, text } = result.value;
  return ok({ bytes: document, text, state: observeDocument(document) });
}

/** Builds the document service of this deployment. */
export function createDocumentService(): DocumentService {
  return {
    start: (text: string) => startDocument(text),
    apply: (document, update, tally) =>
      answered(
        within(Infinity, tally, () =>
          saveUpdateWithin(document, update, {
            ...documentWorkLimits,
            onLoad: (work) => {
              tellLoad(tally, work);
            },
          }),
        ),
      ),
    replaceText: (document, text, tally) =>
      answered(
        within(writtenWork, tally, () => replaceDocumentText(document, text)),
      ),
    editRanges: (document, edits) =>
      answered(
        within(writtenWork, undefined, () =>
          editDocumentRanges(document, edits),
        ),
      ),
    keepWrittenCharacter: (before, after, slots, tally) =>
      answered(
        within(writtenWork, tally, () =>
          keepWrittenCharacter(before, after, slots),
        ),
      ),
    observe: (document: Uint8Array) => observeDocument(document),
    stateVector: (document: Uint8Array) => documentStateVector(document),
    delta: (document: Uint8Array, stateVector: Uint8Array) =>
      encodeDocumentDelta(document, stateVector),
    readText: (document, tally) => {
      const read = countWork(documentWorkLimits.stored, () =>
        readDocumentText(document),
      );
      if (tally !== undefined) tally.spent += read.work;
      tellLoad(tally, read.work);
      return read.done ? ok(read.value) : fail('document_too_complex');
    },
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
