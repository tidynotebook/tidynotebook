/**
 * The ways into the installed application besides its icon: a share of another
 * app, the shortcuts of the icon and the files that the system opens with it.
 * The manifest states them and the application answers them, so both read this
 * one list.
 */

/** The address of the share target and of the page that saves an item. */
export const sharePath = '/share';

/** The query member that names the item that just arrived. */
export const sharedItemMember = 'item';

/** The title of that page. */
export const shareTitle = 'Save shared item';

/** The event of the window after an item was saved, discarded or left. */
export const sharedItemsChanged = 'notesapp:shared-items-changed';

/** The names of the form fields of a share. */
export const shareFields = {
  title: 'title',
  text: 'text',
  url: 'url',
  files: 'files',
} as const;

/**
 * The cache of the items that wait in `shared-items.ts`. A new version of the
 * worker keeps it, and it exists only while an item waits.
 */
export const sharedCacheName = 'notesapp-shared-v1';

/** The cache of the images that are not in their notes yet. */
export const imageCacheName = 'notesapp-images-v1';

/**
 * The cache with the account that is signed in. The worker reads no other
 * storage of the page, and an item that arrives belongs to this account.
 */
export const accountCacheName = 'notesapp-account-v1';
export const accountRecord = '/shared-account';

/** What a shortcut starts in the frame, as the query of its address names it. */
export const startActions = ['new-note', 'today', 'search'] as const;
export type StartAction = (typeof startActions)[number];

/** The query member that names a start action. */
export const startActionMember = 'start';

/** The start action that a value of the query names, or `null`. */
export function startActionOf(value: string | null): StartAction | null {
  return startActions.find((action) => action === value) ?? null;
}

function startAddress(action: StartAction): string {
  return `/?${startActionMember}=${action}`;
}

/** The shortcuts of the icon. A phone shows the first three or four. */
export const appShortcuts = [
  { name: 'New note', url: startAddress('new-note') },
  { name: 'New to-do', url: '/tasks/inbox?add=1' },
  { name: "Today's note", url: startAddress('today') },
  { name: 'Search', url: startAddress('search') },
] as const;
