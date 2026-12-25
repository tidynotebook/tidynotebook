/**
 * The byte operations of one note document.
 *
 * A note holds one Yjs document with one text root. Every value that leaves
 * this module is a byte array or plain text, so no caller holds a Yjs type.
 * Each operation loads a fresh document from bytes, so a refused update can
 * never change the bytes that the caller holds.
 *
 * `applyDocumentUpdate` is the one door for foreign work. A successful Yjs
 * apply is not proof of a valid update: Yjs keeps work whose dependencies
 * have not arrived and applies it later. The door therefore applies to a
 * trial document, then refuses any unresolved insertion or deletion, any
 * structure other than plain text, and any result past the bounds.
 */
import * as Y from 'yjs';
import { documentBounds, type DocumentBounds } from './bounds.ts';
import { textChanges } from './text-changes.ts';
import { WorkLimitError } from './work-limit.ts';

/** The name of the one text root of a note document. */
export const noteTextRoot = 'text';

/** Why an update was refused. The document bytes are unchanged. */
export type DocumentRefusal =
  /** The bytes are not a Yjs update. */
  | 'malformed'
  /** The update or the result is past a bound. */
  | 'too-large'
  /** The update or the document needs more work than the caller allows. */
  | 'too-much-work'
  /** The update writes something other than the plain text root. */
  | 'unsupported-structure'
  /** The update names an insertion or deletion that the document lacks. */
  | 'missing-dependency'
  /** The text that the update would hold is not well formed. */
  | 'not-well-formed'
  /** A range is outside the text, overlaps another, or splits a pair. */
  | 'invalid-range';

/** The outcome of one operation that can refuse. */
export type DocumentResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly refusal: DocumentRefusal };

/** A document after an accepted update, with the text it now holds. */
export type AppliedDocument = {
  readonly document: Uint8Array;
  readonly text: string;
};

/** Loads a document from bytes that this package produced. */
export function loadDocument(document: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  doc.getText(noteTextRoot);
  Y.applyUpdate(doc, document);
  return doc;
}

/** Encodes the whole state of a loaded document. */
function encodeDocument(doc: Y.Doc): Uint8Array {
  return Y.encodeStateAsUpdate(doc);
}

/**
 * Starts a document that holds one text.
 *
 * The server starts every existing note once, and a device starts only a note
 * that it creates. The document takes a fresh client identity, and no caller
 * names one.
 */
export function startDocument(text: string): Uint8Array {
  const doc = new Y.Doc();
  if (text !== '') doc.getText(noteTextRoot).insert(0, text);
  const bytes = encodeDocument(doc);
  doc.destroy();
  return bytes;
}

/** The text that a document holds. */
export function readDocumentText(document: Uint8Array): string {
  const doc = loadDocument(document);
  const text = doc.getText(noteTextRoot).toJSON();
  doc.destroy();
  return text;
}

/** The state vector of a document, which names every insertion it holds. */
export function documentStateVector(document: Uint8Array): Uint8Array {
  return Y.encodeStateVectorFromUpdate(document);
}

/**
 * The work of a document that a peer with one state vector lacks.
 *
 * A state vector serves this delta and nothing else. It does not track
 * deletions, so it never decides whether work is unseen.
 */
export function encodeDocumentDelta(
  document: Uint8Array,
  stateVector: Uint8Array,
): Uint8Array {
  return Y.diffUpdate(document, stateVector);
}

/**
 * The state vector that names the work of both, clock by clock.
 *
 * A device advances the state it believes the server has only by the work
 * that the server accepted. Reading the whole vector of the merged document
 * would name the unsent work of this device as well, and the next save would
 * then send nothing.
 */
export function mergeStateVectors(
  one: Uint8Array,
  other: Uint8Array,
): Uint8Array {
  const merged = new Map(Y.decodeStateVector(one));
  for (const [client, clock] of Y.decodeStateVector(other))
    merged.set(client, Math.max(merged.get(client) ?? 0, clock));
  return Y.encodeStateVector(merged);
}

/**
 * The state vector `known` moved by the insertions of `update` that join it.
 *
 * `documentStateVector` of an update names a writer only when the update
 * holds that writer's work from clock zero, so it cannot measure work that
 * continues earlier work. This reads the structures of the update instead.
 * An update holds the structures of each writer in clock order, and a skipped
 * range takes the place of work that it does not hold. The clock of a writer
 * moves only over a structure that starts at or before it, so after a gap it
 * stays where it is and never jumps over work that `known` lacks. A deletion
 * carries no insertion and moves nothing.
 */
export function advanceCoverage(
  known: Uint8Array,
  update: Uint8Array,
): Uint8Array {
  const covered = Y.decodeStateVector(known);
  for (const struct of Y.decodeUpdate(update).structs) {
    const { client, clock } = struct.id;
    const reached = covered.get(client) ?? 0;
    if (!(struct instanceof Y.Skip) && clock <= reached)
      covered.set(client, Math.max(reached, clock + struct.length));
  }
  return Y.encodeStateVector(covered);
}

/**
 * Whether a document of state vector `holder` holds every insertion that a
 * state vector `seen` names.
 *
 * A draft records the vector of the document that it saw. The open of a note
 * takes the text of its document when that document covers the vector, so a
 * draft that lags its document never becomes work. A state vector does not
 * track deletions, so the caller trusts the answer only for a draft whose
 * document took every local write.
 */
export function stateVectorCovers(
  holder: Uint8Array,
  seen: Uint8Array,
): boolean {
  const held = Y.decodeStateVector(holder);
  for (const [client, clock] of Y.decodeStateVector(seen))
    if ((held.get(client) ?? 0) < clock) return false;
  return true;
}

export function stateVectorHasInserts(vector: Uint8Array): boolean {
  return Y.decodeStateVector(vector).size > 0;
}

/** Merges several updates into one without loading a document. */
export function mergeDocumentUpdates(
  updates: readonly Uint8Array[],
): Uint8Array {
  return Y.mergeUpdates([...updates]);
}

/**
 * Reads the structure of one update, or the reason to refuse it.
 *
 * Only plain text belongs to a note: a string or a deletion inside the text
 * root. A map entry, a formatting mark, an embed, a nested type, or any other
 * value is refused, because no reader of the note can hold it.
 */
function checkStructure(
  update: Uint8Array,
  bounds: DocumentBounds,
): DocumentRefusal | null {
  let decoded: ReturnType<typeof Y.decodeUpdate>;
  try {
    decoded = Y.decodeUpdate(update);
  } catch {
    return 'malformed';
  }
  if (decoded.structs.length > bounds.maxUpdateStructs) return 'too-large';
  for (const struct of decoded.structs) {
    if (!(struct instanceof Y.Item)) continue;
    if (struct.parentSub !== null) return 'unsupported-structure';
    if (typeof struct.parent === 'string' && struct.parent !== noteTextRoot)
      return 'unsupported-structure';
    if (struct.parent !== null && typeof struct.parent !== 'string')
      return 'unsupported-structure';
    const content = struct.content;
    if (
      !(content instanceof Y.ContentString) &&
      !(content instanceof Y.ContentDeleted)
    )
      return 'unsupported-structure';
  }
  return null;
}

/** Whether a trial document holds work that waits for a dependency. */
function waitsForDependency(doc: Y.Doc): boolean {
  return doc.store.pendingStructs !== null || doc.store.pendingDs !== null;
}

/** Whether a trial document gained a root other than the text root. */
function gainedAnotherRoot(doc: Y.Doc): boolean {
  for (const name of doc.share.keys()) if (name !== noteTextRoot) return true;
  return false;
}

/** Why an update is refused before a document loads, or `null`. */
export function updateRefusal(
  update: Uint8Array,
  bounds: DocumentBounds,
): DocumentRefusal | null {
  if (update.byteLength > bounds.maxUpdateBytes) return 'too-large';
  return checkStructure(update, bounds);
}

/** Applies one checked update to a trial document, or refuses it. */
export function joinUpdate(
  doc: Y.Doc,
  update: Uint8Array,
  bounds: DocumentBounds,
): DocumentResult<AppliedDocument> {
  try {
    Y.applyUpdate(doc, update);
  } catch (error) {
    if (error instanceof WorkLimitError) throw error;
    return { ok: false, refusal: 'malformed' };
  }
  if (waitsForDependency(doc))
    return { ok: false, refusal: 'missing-dependency' };
  if (gainedAnotherRoot(doc))
    return { ok: false, refusal: 'unsupported-structure' };
  // A lone surrogate becomes U+FFFD when the text is encoded as UTF-8, so
  // the stored bytes would differ from the text that the document holds.
  // The document is the one door to the text, so the door refuses it.
  const text = doc.getText(noteTextRoot).toJSON();
  if (!text.isWellFormed()) return { ok: false, refusal: 'not-well-formed' };
  const next = encodeDocument(doc);
  if (next.byteLength > bounds.maxDocumentBytes)
    return { ok: false, refusal: 'too-large' };
  return { ok: true, value: { document: next, text } };
}

/**
 * Applies one foreign update to a document, or refuses it.
 *
 * The update applies to a trial document. The caller's bytes never change,
 * so a refusal leaves the accepted state exactly as it was, and a later
 * valid update cannot activate refused work, because that work was never
 * stored.
 */
export function applyDocumentUpdate(
  document: Uint8Array,
  update: Uint8Array,
  bounds: DocumentBounds = documentBounds,
): DocumentResult<AppliedDocument> {
  const refusal = updateRefusal(update, bounds);
  if (refusal !== null) return { ok: false, refusal };
  const doc = loadDocument(document);
  try {
    return joinUpdate(doc, update, bounds);
  } finally {
    doc.destroy();
  }
}

/**
 * Compacts a document or a run of stored updates into one document.
 *
 * Compaction merges updates and lets Yjs collect the content of deleted text,
 * and it keeps every character identity and the epoch. An offline update made
 * against an older state therefore still applies. It is never a new document
 * started from the current text, so it cannot promise a fixed size.
 */
export function compactDocument(updates: readonly Uint8Array[]): Uint8Array {
  const doc = new Y.Doc();
  doc.getText(noteTextRoot);
  for (const update of updates) Y.applyUpdate(doc, update);
  const compacted = encodeDocument(doc);
  doc.destroy();
  return compacted;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The whole character of a text that holds the code unit at `at`. */
function characterAt(text: string, at: number): { start: number; end: number } {
  const found = graphemes.segment(text).containing(at);
  return found === undefined
    ? { start: at, end: at }
    : { start: found.index, end: found.index + found.segment.length };
}

/**
 * Moves the end of an equal part back until it is between two characters of
 * both texts. Flags without a space between them can differ for the full part,
 * so the search has a limit, and past it nothing counts as equal.
 */
function characterBorder(
  equal: number,
  back: (equal: number) => readonly [number, number],
): number {
  let at = equal;
  for (let round = 0; round < 8 && at > 0; round += 1) {
    const next = Math.min(...back(at));
    if (next === at) return at;
    at = Math.max(next, 0);
  }
  return 0;
}

/**
 * A replaced range without the characters that the old and the new text both
 * start and end with. These characters keep their identity, so text that
 * another device typed between them stays at its place.
 *
 * Text that was typed directly beside the range must keep its side, which
 * needs two old characters. So a range that starts or ends with the replaced
 * text keeps two of them.
 */
function withoutEqualEnds(old: string, text: string): DocumentRangeEdit {
  if (old === text) return { offset: 0, length: 0, text: '' };
  const shorter = Math.min(old.length, text.length);
  let start = 0;
  while (start < shorter && old[start] === text[start]) start += 1;
  start = characterBorder(start, (at) => [
    characterAt(old, at).start,
    characterAt(text, at).start,
  ]);
  let end = 0;
  while (
    end < shorter - start &&
    old[old.length - 1 - end] === text[text.length - 1 - end]
  )
    end += 1;
  const toEnd = (from: string, at: number): number => {
    const { start: first, end: next } = characterAt(from, from.length - at);
    return first === from.length - at ? at : from.length - next;
  };
  end = characterBorder(end, (at) => [toEnd(old, at), toEnd(text, at)]);

  if (text.length > start + end) {
    if (start === 0) {
      const second = characterAt(old, 0).end;
      end = Math.min(end, old.length - characterAt(old, second).end);
    } else if (end === 0) {
      const second = characterAt(old, old.length - 1).start - 1;
      start = Math.min(start, characterAt(old, Math.max(second, 0)).start);
    }
  }
  return {
    offset: start,
    length: old.length - start - end,
    text: text.slice(start, text.length - end),
  };
}

/**
 * Replaces one range of a text that is still `source` up to its end.
 *
 * A merge gives two texts with the same neighbour a random order. So the new
 * text goes in after the first character of the old text, where only old text
 * is beside it. Text that another device typed directly before or after the
 * old text then stays on its side of the new text. One character has no text
 * after that place, so there only text that was typed before it keeps its side.
 */
function replaceRange(
  live: Y.Text,
  source: string,
  range: DocumentRangeEdit,
): void {
  const whole = source.slice(range.offset, range.offset + range.length);
  const edit = withoutEqualEnds(whole, range.text);
  const { length, text } = edit;
  const offset = range.offset + edit.offset;
  const old = whole.slice(edit.offset, edit.offset + length);
  const head = text === '' ? 0 : characterAt(old, 0).end;
  const tail = length - head;
  if (text !== '') live.insert(offset + head, text);
  if (tail > 0) live.delete(offset + head + text.length, tail);
  if (head > 0) live.delete(offset, head);
}

/**
 * Writes one text into a document and keeps its identities.
 *
 * The workspace authors text in three places: a restore from History or
 * Trash, an import, and the link rewrites that follow a move. Each of them
 * edits the document rather than starting a new one, so every character that
 * stays keeps its identity and a device that holds older work still merges.
 * The comparison has a limit, so a large rewrite keeps fewer identities.
 */
export function replaceDocumentText(
  document: Uint8Array,
  text: string,
  bounds: DocumentBounds = documentBounds,
): DocumentResult<AppliedDocument> {
  if (!text.isWellFormed()) return { ok: false, refusal: 'not-well-formed' };
  const doc = loadDocument(document);
  try {
    const live = doc.getText(noteTextRoot);
    const current = live.toJSON();
    if (current !== text) {
      doc.transact(() => {
        for (const change of textChanges(current, text).reverse()) {
          replaceRange(live, current, change);
        }
      });
    }
    const next = encodeDocument(doc);
    if (next.byteLength > bounds.maxDocumentBytes)
      return { ok: false, refusal: 'too-large' };
    return { ok: true, value: { document: next, text: live.toJSON() } };
  } finally {
    doc.destroy();
  }
}

/** One exact range in the original UTF-16 text. No text diff is used. */
export type DocumentRangeEdit = {
  readonly offset: number;
  readonly length: number;
  readonly text: string;
};

/** Whether an offset divides the two code units of one Unicode character. */
function splitsPair(text: string, at: number): boolean {
  const before = text.charCodeAt(at - 1);
  const after = text.charCodeAt(at);
  return (
    before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff
  );
}

/**
 * Applies bounded ranges from last to first in one transaction. Every range
 * names original characters. A concurrent insertion has other identities and
 * cannot be removed by this edit. Equal insert points and inserts inside a
 * removed range are refused. Adjacent ranges are allowed.
 */
export function editDocumentRanges(
  document: Uint8Array,
  edits: readonly DocumentRangeEdit[],
  bounds: DocumentBounds = documentBounds,
): DocumentResult<AppliedDocument> {
  if (edits.length > bounds.maxRangeEdits)
    return { ok: false, refusal: 'too-large' };
  const doc = loadDocument(document);
  try {
    const live = doc.getText(noteTextRoot);
    const source = live.toJSON();
    const ordered = [...edits].sort((a, b) => a.offset - b.offset);
    let previous: DocumentRangeEdit | undefined;
    let resultUnits = source.length;
    let insertedUnits = 0;
    for (const edit of ordered) {
      const end = edit.offset + edit.length;
      if (
        !Number.isSafeInteger(edit.offset) ||
        !Number.isSafeInteger(edit.length) ||
        edit.offset < 0 ||
        edit.length < 0 ||
        end > source.length ||
        splitsPair(source, edit.offset) ||
        splitsPair(source, end) ||
        (previous !== undefined &&
          (edit.offset === previous.offset ||
            edit.offset < previous.offset + previous.length))
      )
        return { ok: false, refusal: 'invalid-range' };
      if (!edit.text.isWellFormed())
        return { ok: false, refusal: 'not-well-formed' };
      resultUnits += edit.text.length - edit.length;
      insertedUnits += edit.text.length;
      previous = edit;
    }
    // UTF-8 and document bytes cannot fit if their UTF-16 units exceed this.
    // Bound total inserted text too, before allocating a transaction.
    if (
      resultUnits > bounds.maxDocumentBytes ||
      insertedUnits > bounds.maxDocumentBytes
    )
      return { ok: false, refusal: 'too-large' };
    doc.transact(() => {
      for (const edit of ordered.reverse()) {
        replaceRange(live, source, edit);
      }
    });
    const update = Y.encodeStateAsUpdate(doc, documentStateVector(document));
    return applyDocumentUpdate(document, update, bounds);
  } finally {
    doc.destroy();
  }
}
