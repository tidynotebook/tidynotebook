/**
 * The second notes of a day.
 *
 * Two devices with no connection can each make the note of the same day. The
 * name of the day belongs to the note that reached the server first. The sync
 * gives the other one a free name, or removes it when it holds no words. This
 * device keeps that fact until the person reads it, so the message also comes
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
import { memberSettingsKey, readKeptSetting } from './member-settings.ts';

const record = 'second-day-notes';

const gone = 'gone';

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
  };
}

export type KeptDayNote = {
  readonly fileId: string;
  /** The day as `2026-12-31`. */
  readonly day: string;
  /** The note that has the name of the day. */
  readonly firstId: string;
  readonly isGone: boolean;
};

const heard = new Set<() => void>();

/** Runs `listener` when this tab or another one changes the kept notes. */
export function onSecondDayNotes(listener: () => void): () => void {
  heard.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    heard.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function secondDayNotes(
  accountId: string,
  workspaceId: string,
): readonly KeptDayNote[] {
  return [...readKeptNoteKeys(record, accountId, workspaceId)].flatMap(
    ([fileId, [day, firstId, state]]) =>
      day === undefined || firstId === undefined
        ? []
        : [{ fileId, day, firstId, isGone: state === gone }],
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
  for (const listener of [...heard]) listener();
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
    notice.firstId,
    ...(notice.isGone ? [gone] : []),
  ]);
}

export function forgetSecondDayNote(
  accountId: string,
  workspaceId: string,
  fileId: string,
): void {
  change(accountId, workspaceId, fileId, []);
}
