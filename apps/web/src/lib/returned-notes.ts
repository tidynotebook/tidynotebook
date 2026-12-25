/**
 * The notes and the tasks that this device sends again because the server lost
 * their newest state, for example after a restore from a backup.
 *
 * Any tab can find the loss, also for a workspace that is not open. Browser
 * settings thus keep that the words wait, until a tab made all versions, and
 * the two numbers, until a tab shows them to the person.
 */
import { memberSettingsKey, readKeptSetting } from './member-settings.ts';
import type { WordsPlace } from './write-waiting-words.ts';

const keyOf = (name: string, { accountId, workspaceId }: WordsPlace): string =>
  memberSettingsKey(name, accountId, workspaceId);
const wordsKey = (place: WordsPlace) => keyOf('returned-words', place);

/** `kept` counts the tasks that the server did not take. */
const kinds = ['notes', 'tasks', 'kept'] as const;
type Kind = (typeof kinds)[number];
export type ReturnedWork = Readonly<Record<Kind, number>>;

export const hasReturnedWork = (work: ReturnedWork): boolean =>
  kinds.some((kind) => work[kind] > 0);

const countKey = (place: WordsPlace, kind: Kind) =>
  keyOf(`returned-${kind}`, place);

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

export function noteReturn(
  place: WordsPlace,
  count: number,
  kind: Kind = 'notes',
): void {
  if (count === 0) return;
  change(() => {
    const key = countKey(place, kind);
    const total = countOf(readKeptSetting(key)) + count;
    window.localStorage.setItem(key, String(total));
    if (kind === 'notes') window.localStorage.setItem(wordsKey(place), 'wait');
  });
}

/** Whether words that the server lost still wait for a version. */
export const returnedWordsWait = (place: WordsPlace): boolean =>
  readKeptSetting(wordsKey(place)) !== null;

export function endReturnedWords(place: WordsPlace): void {
  change(() => window.localStorage.removeItem(wordsKey(place)));
}

/** The number of notes, or of tasks, in the message of this tab. */
export function returnedCount(place: WordsPlace, kind: Kind): number {
  try {
    return countOf(window.sessionStorage.getItem(countKey(place, kind)));
  } catch {
    return 0;
  }
}

/** Takes the message for this tab, so that no other tab shows it too. */
export function claimReturnedNotes(place: WordsPlace): void {
  for (const kind of kinds) {
    const key = countKey(place, kind);
    const count = countOf(readKeptSetting(key));
    if (count === 0) continue;
    change(() => {
      const total = returnedCount(place, kind) + count;
      window.sessionStorage.setItem(key, String(total));
      window.localStorage.removeItem(key);
    });
  }
}

export function forgetReturnedNotes(place: WordsPlace): void {
  change(() => {
    for (const kind of kinds)
      window.sessionStorage.removeItem(countKey(place, kind));
  });
}

export function onReturnedNotes(listener: () => void): () => void {
  window.addEventListener('storage', listener);
  document.addEventListener('visibilitychange', listener);
  return () => {
    window.removeEventListener('storage', listener);
    document.removeEventListener('visibilitychange', listener);
  };
}

const counted = (count: number, name: string): string =>
  `${String(count)} ${name}${count === 1 ? '' : 's'}`;

const keptMessage = (kept: number): string =>
  kept === 0
    ? ''
    : kept === 1
      ? '1 task is only on this device. It is in Needs attention.'
      : `${String(kept)} tasks are only on this device. They are in Needs attention.`;

export function returnedWorkMessage(work: ReturnedWork): string {
  const { notes, tasks, kept } = work;
  if (notes + tasks === 0) return keptMessage(kept);
  const names = [
    ...(notes > 0 ? [counted(notes, 'note')] : []),
    ...(tasks > 0 ? [counted(tasks, 'task')] : []),
  ].join(' and ');
  const refused =
    notes > 0
      ? ' If the server refuses a note, its text is in Needs attention.'
      : '';
  return `The server did not have the newest state of ${names}. This device sends ${notes + tasks === 1 ? 'it' : 'them'} again.${refused}${kept > 0 ? ' ' : ''}${keptMessage(kept)}`;
}
