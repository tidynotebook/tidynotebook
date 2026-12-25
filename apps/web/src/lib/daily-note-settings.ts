import {
  cleanFolderPath,
  dailyNoteDate,
  dailyNoteLayoutProblem,
  dailyNotePath,
  defaultDailyNoteLayout,
  type CalendarDate,
  type DailyNoteLayout,
  type DailyNoteLayoutProblem,
} from '@tidynotebook/core';
import { memberSettingsKey } from './member-settings.ts';
import { displayNoteName } from './note-name.ts';
import { dailyNoteSettingsName, parseCachedSettings } from './daily-note.ts';

/**
 * Whether a path is the path of a daily note, by the settings that this device
 * keeps. The default layout answers while it keeps none.
 */
export function isDailyNotePath(
  path: string,
  accountId: string,
  workspaceId: string,
  readSetting: (key: string) => string | null,
): boolean {
  const key = memberSettingsKey(dailyNoteSettingsName, accountId, workspaceId);
  const layout = parseCachedSettings(readSetting(key));
  return dailyNoteDate(path, layout ?? defaultDailyNoteLayout) !== null;
}

/**
 * What a person reads when a folder or a name format cannot name every date,
 * one sentence for each cause.
 */
export const layoutProblemSentences: Readonly<
  Record<DailyNoteLayoutProblem, string>
> = {
  folder: 'That folder name cannot be stored. Change the name and try again.',
  no_year: 'Add a year to the format, for example YYYY.',
  no_month: 'Add a month to the format, for example MM.',
  no_day: 'Add a day to the format, for example DD.',
  path: 'That format makes a name that cannot be stored. Remove the empty folder or the space at the end.',
};

/**
 * The name of the note of one date as the layout writes it, for the preview
 * under the settings. The storage suffix stays hidden.
 */
export function dailyNotePreview(
  date: CalendarDate,
  layout: DailyNoteLayout,
): string {
  return displayNoteName(dailyNotePath(date, layout));
}

/**
 * The layout to store from what the person typed, or `null` when there is
 * nothing to store.
 *
 * The folder and the name format apply when the person leaves the fields,
 * presses Enter, or leaves the page, and not at every keystroke, so a half
 * typed format never moves the calendar. A layout that cannot name every date
 * is not stored, and neither is a layout that the server already holds.
 */
export function layoutToStore(
  typed: DailyNoteLayout,
  stored: DailyNoteLayout,
): DailyNoteLayout | null {
  const layout = {
    folder: cleanFolderPath(typed.folder),
    format: typed.format,
  };
  if (dailyNoteLayoutProblem(layout) !== null) return null;
  if (layout.folder === stored.folder && layout.format === stored.format)
    return null;
  return layout;
}
