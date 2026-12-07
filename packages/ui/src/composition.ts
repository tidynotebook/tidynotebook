/**
 * True while an input method composes text and the key belongs to it.
 *
 * Safari can report the key that confirms a candidate with `isComposing`
 * false and the key code 229, so both count.
 */
export function isComposingKey(event: {
  readonly isComposing: boolean;
  readonly keyCode: number;
}): boolean {
  return event.isComposing || event.keyCode === 229;
}
