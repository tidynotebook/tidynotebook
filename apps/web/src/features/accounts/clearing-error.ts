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
