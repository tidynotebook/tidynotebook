/**
 * The byte API of a note document.
 *
 * Every export takes and returns bytes or text, so no Yjs type reaches core,
 * sync, storage, or a web feature. The live editor reads the private
 * `./editor-bridge` entry, which only `packages/editor` may import.
 */
export type { DocumentBounds } from './bounds.ts';
export { documentBounds } from './bounds.ts';
export type {
  AppliedDocument,
  DocumentRefusal,
  DocumentRangeEdit,
  DocumentResult,
  SlotsOf,
  WrittenDocument,
} from './document.ts';
export {
  advanceCoverage,
  applyDocumentUpdate,
  compactDocument,
  editDocumentRanges,
  documentStateVector,
  encodeDocumentDelta,
  mergeDocumentUpdates,
  mergeStateVectors,
  noteTextRoot,
  readDocumentText,
  readSeenText,
  replaceDocumentText,
  startDocument,
  stateVectorCovers,
  stateVectorHasInserts,
} from './document.ts';
export type { Coverage, DocumentInEpoch, ObservedInEpoch } from './observed.ts';
export {
  observeDocument,
  observedCoverage,
  observedCovers,
} from './observed.ts';
export type {
  DocumentSession,
  SessionChange,
  SessionOrigin,
} from './session.ts';
export { openDocumentSession } from './session.ts';
export type {
  RecoveryAmbiguity,
  RecoveryInput,
  RecoveryOutcome,
} from './recovery.ts';
export { recoverLegacyText } from './recovery.ts';
export type { TextInsert } from './place.ts';
export { insertAtPlace, offsetOfPlace, placeAt } from './place.ts';
export type { TextSlot } from './written-character.ts';

export {
  decodeNoteSync,
  encodeNoteSync,
  updateActors,
  decodeNoteAwareness,
  encodeNoteAwareness,
  type NoteSync,
  type AwarenessEntry,
} from './live.ts';

export {
  loadsWithin,
  saveUpdateWithin,
  writeWithin,
  type WorkLimits,
} from './limited-update.ts';
export { countWork, type CountedWork, type WorkCount } from './work-limit.ts';
