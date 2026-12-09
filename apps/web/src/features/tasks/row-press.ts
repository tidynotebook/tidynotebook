/** The parts of a row that act on their own, so a press on them keeps the editor closed. */
const ownControl =
  'button, a, input, textarea, select, label, summary, [role="menu"], [role="menuitem"], [role="dialog"], [contenteditable]';

type PressTarget = { closest(selector: string): unknown };

/**
 * Whether a press on a task row opens the row. A press on the complete
 * check, a mark, the menu or a link acts on that control alone. A press in a
 * popup that React renders through a portal reaches the row as well, so a
 * target outside the row never opens it.
 */
export function rowPressOpens<T extends PressTarget>(
  target: T | null,
  row: { contains(other: T): boolean },
): boolean {
  if (target === null || !row.contains(target)) return false;
  return target.closest(ownControl) === null;
}
