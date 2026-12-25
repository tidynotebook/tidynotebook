/**
 * Whether a field of a task can take the focus when it shows. A person who
 * opened the search or another field meanwhile keeps the focus there.
 */
export function mayTakeFocus(): boolean {
  const active = document.activeElement;
  return (
    !active ||
    active.closest('#task-line') !== null ||
    active.closest(
      '[role="dialog"], input, textarea, [contenteditable="true"]',
    ) === null
  );
}
