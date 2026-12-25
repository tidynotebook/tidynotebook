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

/** One record of one note, as this device keeps it. */
export function noteMemory(
  name: KeptNoteRecord,
  accountId: string,
  workspaceId: string,
  fileId: string,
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
 * The last place of a note. The daily note of today opens at its start, and its
 * place counts from the next day.
 */
export function useNotePlace(
  {
    accountId,
    workspaceId,
    fileId,
  }: {
    readonly accountId: string;
    readonly workspaceId: string;
    readonly fileId: string;
  },
  path: string,
): NoteMemory {
  const { settings } = useDailyNotes();
  const zone = useAccountZone();
  const memory = noteMemory('note-places', accountId, workspaceId, fileId);
  const layout =
    settings.status === 'ready' ? settings.settings : defaultDailyNoteSettings;
  return dailyNotePath(today(zone), layout) === path
    ? { ...memory, read: () => [] }
    : memory;
}
