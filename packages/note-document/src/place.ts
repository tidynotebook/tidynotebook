/**
 * A place in the text of a note that stays right while the text changes.
 *
 * An offset is wrong as soon as another device or the person writes before
 * it. A place names the character before it, so it moves with that character,
 * and it stays where the character was after a deletion.
 */
import * as Y from 'yjs';
import { documentBounds, type DocumentBounds } from './bounds.ts';
import {
  documentStateVector,
  encodeDocumentDelta,
  loadDocument,
  noteTextRoot,
  type DocumentResult,
} from './document.ts';
import { liveDocumentOf, type DocumentSession } from './session.ts';

/** The place directly after the character before `offset`. */
function placeIn(doc: Y.Doc, offset: number): Uint8Array {
  return Y.encodeRelativePosition(
    Y.createRelativePositionFromTypeIndex(
      doc.getText(noteTextRoot),
      offset,
      -1,
    ),
  );
}

/** The offset of a place, or `null` in a document that never had it. */
function offsetIn(doc: Y.Doc, place: Uint8Array): number | null {
  try {
    const position = Y.decodeRelativePosition(place);
    return (
      Y.createAbsolutePositionFromRelativePosition(position, doc)?.index ?? null
    );
  } catch {
    return null;
  }
}

/** The place at one offset of the text of an open note. */
export function placeAt(session: DocumentSession, offset: number): Uint8Array {
  return placeIn(liveDocumentOf(session), offset);
}

/** The offset of a place in the text of an open note, or `null`. */
export function offsetOfPlace(
  session: DocumentSession,
  place: Uint8Array,
): number | null {
  return offsetIn(liveDocumentOf(session), place);
}

/** Text to write at one offset. `end` is the offset in it that follows. */
export type TextInsert = {
  readonly offset: number;
  readonly text: string;
  readonly end: number;
};

/**
 * Writes text at a place of a stored document. `insertion` gets the text and
 * the offset of the place, or `null` when the document does not have it.
 * The answer holds the new work alone and the place after the insertion.
 */
export function insertAtPlace(
  document: Uint8Array,
  place: Uint8Array | null,
  insertion: (text: string, offset: number | null) => TextInsert,
  bounds: DocumentBounds = documentBounds,
): DocumentResult<{ readonly update: Uint8Array; readonly place: Uint8Array }> {
  const doc = loadDocument(document);
  try {
    const live = doc.getText(noteTextRoot);
    const { offset, text, end } = insertion(
      live.toJSON(),
      place === null ? null : offsetIn(doc, place),
    );
    if (!text.isWellFormed()) return { ok: false, refusal: 'not-well-formed' };
    live.insert(offset, text);
    const next = Y.encodeStateAsUpdate(doc);
    if (next.byteLength > bounds.maxDocumentBytes)
      return { ok: false, refusal: 'too-large' };
    return {
      ok: true,
      value: {
        update: encodeDocumentDelta(next, documentStateVector(document)),
        place: placeIn(doc, offset + end),
      },
    };
  } finally {
    doc.destroy();
  }
}
