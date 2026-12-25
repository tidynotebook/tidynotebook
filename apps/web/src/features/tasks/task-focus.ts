/**
 * Whether a field of a task can take the focus when it shows. A person who
 * opened the search or another field meanwhile keeps the focus there. `own` is the form of the field.
 */
export function mayTakeFocus(own = '#task-line'): boolean {
  const active = document.activeElement;
  return (
    !active ||
    active.closest(own) !== null ||
    active.closest(
      '[role="dialog"], input, textarea, [contenteditable="true"]',
    ) === null
  );
}
