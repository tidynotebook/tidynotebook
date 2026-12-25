/** The hints that a person closed or used, for each account of this browser. */

const keyOf = (id: string, accountId: string): string =>
  `notesapp.setup-hint.${id}.${accountId}`;

export function isHintClosed(id: string, accountId: string): boolean {
  try {
    return window.localStorage.getItem(keyOf(id, accountId)) === 'dismissed';
  } catch {
    return false;
  }
}

export function closeHint(id: string, accountId: string): void {
  try {
    window.localStorage.setItem(keyOf(id, accountId), 'dismissed');
  } catch {
    // The hint stays closed on this page if storage is unavailable.
  }
}
