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
