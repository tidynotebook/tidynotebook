import { differentPasswords } from '../../lib/password-policy.ts';

/**
 * The change handler of a field that takes its own error away. A handler on
 * the form would also hear the other fields, and take the error away too early.
 */
export function clearingError<Value>(
  set: (value: Value) => void,
  clear: () => void,
): (value: Value) => void {
  return (value) => {
    set(value);
    clear();
  };
}

/** Keeps each error but this one, for a field that is a part of it only. */
export function without(message: string): (current: string) => string {
  return (current) => (current === message ? '' : current);
}

/**
 * The change handler of the second password field. It keeps an error of the
 * password itself, which the second field does not change.
 */
export function clearingDifference(
  set: (value: string) => void,
  setError: (next: (current: string) => string) => void,
): (value: string) => void {
  return clearingError(set, () => setError(without(differentPasswords)));
}
