/** Where the focus goes from a row of the task list. */

export const rowSelector = '[data-task-row]';

/**
 * The row above or below the row that holds `from`. For a row that leaves the
 * list, `removing` also takes the row on its other side. A completed list can
 * show one task many times, and `task` skips each of them. A row that already
 * leaves takes no focus.
 */
export function rowFocusTarget(
  from: HTMLElement,
  direction: number,
  removing?: 'row' | 'task',
): HTMLElement | null {
  const current = from.closest<HTMLElement>(rowSelector);
  const rows = Array.from(
    from.closest('main')?.querySelectorAll<HTMLElement>(rowSelector) ?? [],
  ).filter(
    (row) =>
      row === current ||
      (!row.closest('[inert]') &&
        (removing !== 'task' ||
          row.dataset.taskRow !== current?.dataset.taskRow)),
  );
  const index = rows.findIndex((row) => row === current);
  return (
    rows[index + direction] ??
    (removing ? rows[index - direction] : undefined) ??
    null
  );
}

/** The heading of the page that holds `from`, also after `from` left it. */
export function pageHeading(from: HTMLElement) {
  return from.closest('main')?.querySelector('h1') ?? null;
}

/** Focuses `next`, or the heading of the page when `next` cannot take it. */
export function focusOrHeading(
  next: HTMLElement | null,
  heading: HTMLElement | null,
) {
  if (
    next?.isConnected &&
    !(next instanceof HTMLButtonElement && next.disabled)
  )
    next.focus();
  else if (heading?.isConnected) {
    heading.tabIndex = -1;
    heading.focus();
  }
}
