/**
 * The address that this tab shows inside a workspace of the account.
 *
 * The next account of the same tab starts at the same address after a sign-out
 * or a session that ended. That address is not a link that the person opened,
 * so they go to their own notes and do not read a refusal. The tab keeps it,
 * because a sign-in can leave the page and come back.
 */
const key = 'notesapp:open-address';

export function keepOpenAddress(pathname: string): void {
  try {
    window.sessionStorage.setItem(key, pathname);
  } catch {
    // Without storage, the page without access shows.
  }
}

export function isOpenAddress(pathname: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === pathname;
  } catch {
    return false;
  }
}
