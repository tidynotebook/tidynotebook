/**
 * The path of the daily note of one date.
 *
 * A daily note is an ordinary note. Its path is the one fact that makes it
 * the note of a date: the folder of the settings, then the name that the name
 * format gives the date, then the note suffix. A `/` in the format makes
 * folders below the folder. A note that a person moves or renames away from
 * that path is no longer the note of its date.
 */
import type { CalendarDate } from '../dates/calendar.ts';
import { formatDate, parseDate } from '../dates/format.ts';

/** Where the daily notes of a member live and how each one is named. */
export type DailyNoteLayout = {
  /** A folder path, or an empty text for the top of the workspace. */
  readonly folder: string;
  /** The name format, as the date tokens of `dates/format.ts`. */
  readonly format: string;
};

/** The note suffix. `files/path.ts` states that every note path ends in it. */
const noteSuffix = '.md';

/** The path of the daily note of one date. */
export function dailyNotePath(
  date: CalendarDate,
  layout: DailyNoteLayout,
): string {
  const name = `${formatDate(date, layout.format)}${noteSuffix}`;
  return layout.folder === '' ? name : `${layout.folder}/${name}`;
}

/**
 * The date whose daily note this path is, or `null` for any other note.
 *
 * The answer is the inverse of `dailyNotePath`: a path outside the folder, a
 * name that the format does not write, or a day that the calendar does not
 * hold is not a daily note.
 */
export function dailyNoteDate(
  path: string,
  layout: DailyNoteLayout,
): CalendarDate | null {
  const prefix = layout.folder === '' ? '' : `${layout.folder}/`;
  if (!path.startsWith(prefix) || !path.endsWith(noteSuffix)) return null;
  return parseDate(
    path.slice(prefix.length, path.length - noteSuffix.length),
    layout.format,
  );
}
