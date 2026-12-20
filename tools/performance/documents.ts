/**
 * The document work that a save carries, as a device builds it.
 *
 * A save carries work, not text. A tool that writes a note therefore holds a
 * document, folds its text into it, and sends the update that follows the
 * state the server already has.
 */
import {
  documentStateVector,
  encodeDocumentDelta,
  observeDocument,
  replaceDocumentText,
  startDocument,
} from '@tidynotebook/note-document';

/** The base64 of one byte string, as the contract states it. */
function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

/** The document of one device, with the state the server has of it. */
export type HeldDocument = {
  readonly bytes: Uint8Array;
  readonly appliedVector: Uint8Array;
  readonly epoch: number;
};

/** An empty document, which is what a device holds before it writes. */
export function emptyDocument(): HeldDocument {
  const bytes = startDocument('');
  return { bytes, appliedVector: documentStateVector(bytes), epoch: 1 };
}

/** The document of a note that the server holds, from its base64. */
export function documentOf(value: string, epoch: number): HeldDocument {
  const bytes = new Uint8Array(Buffer.from(value, 'base64'));
  return { bytes, appliedVector: documentStateVector(bytes), epoch };
}

/** One save of a text, and the document that the device then holds. */
export function saveOf(
  document: HeldDocument,
  text: string,
): {
  readonly save: {
    readonly update: string;
    readonly epoch: number;
    readonly observed: string;
  };
  readonly document: HeldDocument;
} {
  const written = replaceDocumentText(document.bytes, text);
  if (!written.ok)
    throw new Error(`The document refused the text: ${written.refusal}.`);
  const bytes = written.value.document;
  return {
    save: {
      update: base64(encodeDocumentDelta(bytes, document.appliedVector)),
      epoch: document.epoch,
      observed: base64(observeDocument(document.bytes)),
    },
    document: {
      bytes,
      appliedVector: documentStateVector(bytes),
      epoch: document.epoch,
    },
  };
}
