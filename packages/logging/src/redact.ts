/**
 * The one redaction step of every string field of a record.
 *
 * The event catalog already keeps note text out, because no event has a
 * free text field. This step is the second guard: a value that a caller
 * filled with the wrong string still cannot carry an address or a secret.
 */

/** The marker that replaces each redacted part. */
export const redactedMarker = '[redacted]';

const detectors: readonly RegExp[] = [
  // An email address.
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  // A bearer or basic credential.
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi,
  // A JSON web token.
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g,
  // A long secret: 32 or more characters of one token alphabet. A UUID has
  // hyphens every 12 characters at most, and a slash ends a run, so an
  // identifier and an address path stay readable.
  /[A-Za-z0-9_+]{32,}={0,2}/g,
];

/** The value with every address and secret replaced by the marker. */
export function redactText(value: string): string {
  let result = value;
  for (const detector of detectors)
    result = result.replace(detector, redactedMarker);
  return result;
}

/** One field value after redaction. Only a string can change. */
export function redactValue(value: unknown): unknown {
  return typeof value === 'string' ? redactText(value) : value;
}
