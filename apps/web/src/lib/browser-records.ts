/**
 * The names of what the app stores in the browser, and what goes when an account
 * leaves. `account-records.ts` removes them.
 *
 * Each name of a store is in one of these lists. The test
 * `tools/checks/browser-records.test.mjs` reads the source and fails for a name
 * that is in none of them, so a new record needs a decision about the sign-out.
 */
/**
 * The records of one account in the local storage. A key is
 * `notesapp.<name>:<account>`, and a workspace can follow the account.
 */
export const accountRecords = [
  'app-access',
  'closed-sections',
  'daily-notes',
  'empty-folders',
  'favourites',
  'first-note-dismissed',
  'folder-moves',
  // No code writes it now. A device can still hold it from an older version.
  'has-tags',
  'note-places',
  'note-words',
  'open-folders',
  'opened-notes',
  'plan-storage',
  'recent-folders',
  'returned-kept',
  'returned-notes',
  'returned-tasks',
  'returned-words',
  'second-day-notes',
  'setup-hint',
  'task-words',
  'templates',
  'workspace',
  'workspaces',
] as const;

export type AccountRecord = (typeof accountRecords)[number];

/** The changes of display settings that wait, by account in one record. */
export const unsentDisplayKey = 'notesapp.display-unsent';

/** The records with no account in their key that go with each sign-out. */
export const signedInRecords = [
  'notesapp.cached-account',
  'notesapp.slash-recent',
  'notesapp.theme-imported',
] as const;

/** The look and the state of the device. They name no account. */
export const deviceRecords = [
  'notesapp.display',
  'notesapp.folder-counts',
  'notesapp.note-order',
  // Names the account that the tabs have open, and after a sign-out none.
  'notesapp.open-account',
  'notesapp.persistence-asked',
  'notesapp.persistence-notice-closed',
  'notesapp.reading-time',
  // Says that the last sign-out removed the work too. It names the account only
  // while the browser refuses to remove a part of it.
  'notesapp.removed-work',
  'notesapp.sidebar',
  'notesapp.sidebar-view',
  'notesapp.sideRegion',
  'notesapp.theme',
  // An imported theme goes, see `forgetSignedIn`.
  'notesapp.theme-family',
  // Names an account and its channel. `endLeftSession` removes it.
  'tidy-notebook.push-channel',
] as const;

/** The records of one tab that go with the account, before their variable part. */
export const accountTabRecords = [
  'notesapp.last-route.',
  'notesapp.returned-kept:',
  'notesapp.returned-notes:',
  'notesapp.returned-tasks:',
] as const;

/** The records of one tab that a sign-out leaves. */
export const tabRecords = [
  // The path that the address bar of the tab shows too.
  'notesapp:open-address',
  'notesapp.sync-worker',
  // An invitation that a person opened can be for their other account.
  'notesapp:workspace-invite-return',
] as const;

/** The caches, and what removes the data of an account from each of them. */
export const cacheNames = {
  'notesapp-account-v1': 'rememberAccount',
  'notesapp-app-': 'holds the files of the app',
  'notesapp-failed-updates': 'holds the names of builds',
  'notesapp-images-v1': 'clearAccount',
  'notesapp-pinned-v1': 'dropPinnedImages',
  'notesapp-shared-v1': 'clearAccount',
} as const;

/** The databases, and what removes the data of an account from each of them. */
export const databaseNames = {
  notesapp: 'clearPrivateData and clearIdleAccounts of the local store',
  'tidy-notebook-reminder-displays': 'clearDisplays',
} as const;
