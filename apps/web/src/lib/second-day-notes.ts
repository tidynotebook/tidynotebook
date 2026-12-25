/**
 * The second notes of a day.
 *
 * Two devices with no connection can each make the note of the same day. The
 * name of the day belongs to the note that reached the server first. The sync
 * gives the other one a free name, or removes it when nobody wrote in it. This
 * device keeps a new name until the person reads it, so the message also comes
 * in another note, in another tab and after a reload.
 */
import {
  dailyNoteDate,
  defaultDailyNoteLayout,
  formatCalendarDate,
  newNoteTemplateText,
} from '@tidynotebook/core';
import type { DayNotes, LocalStore, SyncNotice } from '@tidynotebook/sync';
import { dailyNoteSettingsName, parseCachedSettings } from './daily-note.ts';
import {
  readKeptNoteKeys,
  withKeptNoteKeys,
  writeKeptNoteKeys,
} from './kept-note-keys.ts';
import { readStored } from '../app/stored-value.ts';
import { memberSettingsKey, readKeptSetting } from './member-settings.ts';
import { whileNoteIsClosed } from './open-note-lock.ts';
import {
  secondDayRecord as record,
  tellSecondDayNotes,
} from './second-day-record.ts';

const settingsOf = (accountId: string, workspaceId: string) =>
  parseCachedSettings(
    readKeptSetting(
      memberSettingsKey(dailyNoteSettingsName, accountId, workspaceId),
    ),
  );

/** The day of a path, by the settings that this device keeps. */
const dayOf = (accountId: string, workspaceId: string, path: string) =>
  dailyNoteDate(
    path,
    settingsOf(accountId, workspaceId) ?? defaultDailyNoteLayout,
  );

type NoteTexts = {
  readonly readCachedNote: (
    ...note: Parameters<LocalStore['readCachedNote']>
  ) => Promise<{ readonly text: string } | null>;
};

/** What the sync asks about the daily notes of one member. */
export function dayNotesOf(
  store: NoteTexts,
  accountId: string,
  workspaceId: string,
): DayNotes {
  return {
    isDayPath: (path) => dayOf(accountId, workspaceId, path) !== null,
    firstText: async (path, madeAt) => {
      const templateId =
        settingsOf(accountId, workspaceId)?.templateFileId ?? null;
      const date = dayOf(accountId, workspaceId, path);
      if (templateId === null || date === null) return null;
      const template = await store
        .readCachedNote(accountId, workspaceId, templateId)
        .catch(() => null);
      return template === null
        ? null
        : newNoteTemplateText(template.text, path, new Date(madeAt), date);
    },
    whileUnused: async (fileId, remove) => {
      const favourites = readStored(
        memberSettingsKey('favourites', accountId, workspaceId),
      );
      if (favourites?.includes(fileId) !== true)
        await whileNoteIsClosed(fileId, remove);
    },
  };
}

export type KeptDayNote = {
  readonly fileId: string;
  /** The day as `2026-12-31`. */
  readonly day: string;
};

export function secondDayNotes(
  accountId: string,
  workspaceId: string,
): readonly KeptDayNote[] {
  return [...readKeptNoteKeys(record, accountId, workspaceId)].flatMap(
    ([fileId, [day]]) => (day === undefined ? [] : [{ fileId, day }]),
  );
}

function change(
  accountId: string,
  workspaceId: string,
  fileId: string,
  keys: readonly string[],
): void {
  writeKeptNoteKeys(
    record,
    accountId,
    workspaceId,
    withKeptNoteKeys(
      readKeptNoteKeys(record, accountId, workspaceId),
      fileId,
      keys,
    ),
  );
  tellSecondDayNotes();
}

export function keepSecondDayNote(
  accountId: string,
  workspaceId: string,
  notice: Extract<SyncNotice, { readonly kind: 'second-day-note' }>,
): void {
  const date = dayOf(accountId, workspaceId, notice.path);
  if (date === null) return;
  change(accountId, workspaceId, notice.fileId, [
    formatCalendarDate(date),
  ]);
}

export function forgetSecondDayNote(
  accountId: string,
  workspaceId: string,
  fileId: string,
): void {
  change(accountId, workspaceId, fileId, []);
}
