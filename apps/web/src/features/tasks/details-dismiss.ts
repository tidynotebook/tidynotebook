const keepsDetails =
  '[data-task-row], button, a, input, textarea, select, label, summary, form, [role="menu"], [role="dialog"], [role="separator"], [contenteditable]';

/**
 * A press on the empty part of the task page closes the docked details. A
 * press on a row, a control, a form or a popup keeps them, and so does a
 * press outside the page, such as the navigation or the details themselves.
 */
export function closesDetails(target: {
  closest(selector: string): unknown;
}): boolean {
  return !!target.closest('main') && !target.closest(keepsDetails);
}
