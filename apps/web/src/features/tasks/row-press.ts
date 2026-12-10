/** The parts of a row that act on their own, so a press on them does not select or edit the row. */
const ownControl =
  'button, a, input, textarea, select, label, summary, [role="menu"], [role="menuitem"], [role="dialog"], [contenteditable]';

type PressTarget = { closest(selector: string): unknown };

/**
 * Whether a press on a task row acts on the row. A press on the complete
 * check, a mark, the menu or a link acts on that control alone. A press in a
 * popup that React renders through a portal reaches the row as well, so a
 * target outside the row never acts on it.
 */
export function rowPressOpens<T extends PressTarget>(
  target: T | null,
  row: { contains(other: T): boolean },
): boolean {
  if (target === null || !row.contains(target)) return false;
  return target.closest(ownControl) === null;
}

/** The longest time between two taps that still makes a double tap. */
export const doubleTapMs = 500;

/**
 * Whether a click on a row edits the task. A click only selects. A second
 * touch tap soon after the first edits, because a touch browser does not
 * always send a double click.
 */
export function rowClickEdits(
  touch: boolean,
  sinceLastTap: number,
  editable: boolean,
): boolean {
  return editable && touch && sinceLastTap <= doubleTapMs;
}

/**
 * Whether a double click on a row edits the task. A double tap already
 * edits through its second click, so a touch double click does nothing.
 */
export function rowDoubleClickEdits(
  touch: boolean,
  editable: boolean,
): boolean {
  return editable && !touch;
}
