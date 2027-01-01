import { rowSelector } from './row-focus.ts';

/** The first row after `place`, which holds no row, else the last one before. */
export function rowAfterPlace(place: Element): HTMLElement | null {
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>(`main ${rowSelector}`),
  ).filter((row) => !row.closest('[inert]'));
  const isAfter = (row: HTMLElement) =>
    (place.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) > 0;
  return rows.find(isAfter) ?? rows.at(-1) ?? null;
}

/** The first row after the rows of these tasks, else the last one before. */
export function rowAfterRows(tasks: ReadonlySet<string>): HTMLElement | null {
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>(`main ${rowSelector}`),
  );
  const leaves = (row: HTMLElement) => tasks.has(row.dataset.taskRow ?? '');
  const last = rows.findLastIndex(leaves);
  const stays = (row: HTMLElement) => !leaves(row) && !row.closest('[inert]');
  return (
    rows.slice(last + 1).find(stays) ??
    rows.slice(0, Math.max(last, 0)).findLast(stays) ??
    null
  );
}
