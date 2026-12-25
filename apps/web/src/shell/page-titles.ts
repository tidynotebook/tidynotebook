import { publishedLinksTitle } from '../features/publishing/published-links-title.ts';
import { accountsTitle } from '../lib/account-routes.ts';
import { appChangesTitle } from '../lib/app-changes-title.ts';
import type { PageTitles } from '../lib/breadcrumb.ts';
import { attentionTitle } from '../lib/save-status-words.ts';
import { shareTitle } from '../pwa/app-entries.ts';
import { settingsTitle } from '../lib/settings-address.ts';
import { searchTitle } from '../lib/search-title.ts';
import { tagsTitle } from '../lib/tags-title.ts';
import { notFoundTitle } from './not-found-title.ts';

/** The name of the screen that lists every note of the workspace. */
export const allNotesTitle = 'All notes';

/**
 * The word of each page of the frame that names no note.
 *
 * Each word comes from the screen that owns it, and the route table names
 * which page is open.
 */
export const pageTitles: PageTitles = {
  tasks: 'Tasks',
  notes: allNotesTitle,
  tags: tagsTitle,
  search: searchTitle,
  trash: 'Trash',
  published: publishedLinksTitle,
  accounts: accountsTitle,
  'app-changes': appChangesTitle,
  attention: attentionTitle,
  share: shareTitle,
  settings: settingsTitle,
  'not-found': notFoundTitle,
};
