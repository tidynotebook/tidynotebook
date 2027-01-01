/**
 * The record of the second notes of a day, without the code that reads it. The
 * start of the application needs only this part (`second-day-notes.ts`).
 */
import { readStored } from '../app/stored-value.ts';
import { memberSettingsKey } from './member-settings.ts';

export const secondDayRecord = 'second-day-notes';

/** A page hears `storage` only for a change of another tab. */
const changes = ['storage', 'notesapp:second-day-notes'] as const;

/** Runs `listener` when this tab or another one changes the kept notes. */
export function onSecondDayNotes(listener: () => void): () => void {
  for (const change of changes) window.addEventListener(change, listener);
  return () => {
    for (const change of changes) window.removeEventListener(change, listener);
  };
}

export function tellSecondDayNotes(): void {
  window.dispatchEvent(new Event(changes[1]));
}

/** What this device keeps, as stored, or an empty text for nothing. */
export function storedSecondDayNotes(
  accountId: string,
  workspaceId: string,
): string {
  const stored = readStored(
    memberSettingsKey(secondDayRecord, accountId, workspaceId),
  );
  return stored === null || stored === '[]' ? '' : stored;
}
