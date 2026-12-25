/**
 * The notes that this device sends again because the server lost their newest
 * words, for example after a restore from a backup.
 *
 * Any tab can find the loss, also for a workspace that is not open. Browser
 * settings thus keep that the words wait, until a tab made all versions, and
 * the number of the notes, until a tab shows it to the person.
 */
import type { AccountRecord } from './browser-records.ts';
import { memberSettingsKey, readKeptSetting } from './member-settings.ts';
import type { WordsPlace } from './write-waiting-words.ts';

const keyOf = (
  name: AccountRecord,
  { accountId, workspaceId }: WordsPlace,
): string => memberSettingsKey(name, accountId, workspaceId);
const countKey = (place: WordsPlace) => keyOf('returned-notes', place);
const wordsKey = (place: WordsPlace) => keyOf('returned-words', place);

const countOf = (source: string | null): number => {
  const count = Number(source);
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
};

/** The notes also go to the server when no setting can say so. */
function change(write: () => void): void {
  try {
    write();
  } catch {
    return;
  }
  // Browsers tell a change of a setting only to the other tabs.
  window.dispatchEvent(new Event('storage'));
}

export function noteReturn(place: WordsPlace, count: number): void {
  change(() => {
    const total = countOf(readKeptSetting(countKey(place))) + count;
    window.localStorage.setItem(countKey(place), String(total));
    window.localStorage.setItem(wordsKey(place), 'wait');
  });
}

/** Whether words that the server lost still wait for a version. */
export const returnedWordsWait = (place: WordsPlace): boolean =>
  readKeptSetting(wordsKey(place)) !== null;

export function endReturnedWords(place: WordsPlace): void {
  change(() => window.localStorage.removeItem(wordsKey(place)));
}

/** The number of notes in the message of this tab. */
export function returnedNotes(place: WordsPlace): number {
  try {
    return countOf(window.sessionStorage.getItem(countKey(place)));
  } catch {
    return 0;
  }
}

/** Takes the message for this tab, so that no other tab shows it too. */
export function claimReturnedNotes(place: WordsPlace): void {
  const count = countOf(readKeptSetting(countKey(place)));
  if (count === 0) return;
  change(() => {
    const total = returnedNotes(place) + count;
    window.sessionStorage.setItem(countKey(place), String(total));
    window.localStorage.removeItem(countKey(place));
  });
}

export function forgetReturnedNotes(place: WordsPlace): void {
  change(() => window.sessionStorage.removeItem(countKey(place)));
}

export function onReturnedNotes(listener: () => void): () => void {
  window.addEventListener('storage', listener);
  document.addEventListener('visibilitychange', listener);
  return () => {
    window.removeEventListener('storage', listener);
    document.removeEventListener('visibilitychange', listener);
  };
}

export function returnedNotesMessage(count: number): string {
  const refused =
    'If the server refuses a note, its text is in Needs attention.';
  return count === 1
    ? `The server did not have the newest words of 1 note. This device sends the note again. ${refused}`
    : `The server did not have the newest words of ${String(count)} notes. This device sends these notes again. ${refused}`;
}
