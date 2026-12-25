import { dailyNotePath, defaultDailyNoteSettings } from '@tidynotebook/core';
import type { NoteMemory } from '@tidynotebook/editor';
import { keptAccountId } from '../../app/kept-account.ts';
import {
  readKeptNoteKeys,
  withKeptNoteKeys,
  writeKeptNoteKeys,
  type KeptNoteRecord,
} from '../../lib/kept-note-keys.ts';
import { today, useAccountZone } from '../daily-notes/account-day.ts';
import { useDailyNotes } from '../daily-notes/daily-notes-context.ts';

type OpenNote = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
};

/** One record of one note, as this device keeps it. */
function noteMemory(
  name: KeptNoteRecord,
  { accountId, workspaceId, fileId }: OpenNote,
): NoteMemory {
  return {
    read: () =>
      readKeptNoteKeys(name, accountId, workspaceId).get(fileId) ?? [],
    keep: (keys) => {
      // The editor closes after a sign-out removed the records of the account.
      if (keptAccountId() !== accountId) return;
      const kept = readKeptNoteKeys(name, accountId, workspaceId);
      writeKeptNoteKeys(
        name,
        accountId,
        workspaceId,
        withKeptNoteKeys(kept, fileId, keys),
      );
    },
  };
}

/**
 * The closed sections and the last place of a note. The daily note of today
 * opens at its start, and its place counts from the next day.
 */
export function useNoteMemory(
  note: OpenNote,
  path: string,
): { readonly folds: NoteMemory; readonly place: NoteMemory } {
  const { settings } = useDailyNotes();
  const zone = useAccountZone();
  const layout =
    settings.status === 'ready' ? settings.settings : defaultDailyNoteSettings;
  const isToday = dailyNotePath(today(zone), layout) === path;
  const place = noteMemory('note-places', note);
  return {
    folds: noteMemory('closed-sections', note),
    place: isToday ? { ...place, read: () => [] } : place,
  };
}
