import type { CalendarDate } from '../dates/calendar.ts';
import { dateFormatProblem, formatDate } from '../dates/format.ts';
import { isStoredFolderPath, normalizePath } from '../files/path.ts';
import { dailyNotePath, type DailyNoteLayout } from './path.ts';

/** The layout which a member starts with. */
export const defaultDailyNoteLayout: DailyNoteLayout = {
  folder: 'Daily notes',
  format: 'YYYY-MM-DD',
};

/**
 * Dates whose names hold the longest words of a format.
 *
 * September and Wednesday are the longest names of a month and of a weekday,
 * and the 30th is a two digit day, so a format whose name of these dates
 * passes the path rules passes them for every date: a token writes letters
 * and digits alone, and the rest of the name does not change with the date.
 */
const sampleDates: readonly CalendarDate[] = [
  { year: 2026, month: 9, day: 30 },
  { year: 2026, month: 1, day: 1 },
];

/** Why a layout cannot name the daily notes, or `null` when it can. */
export type DailyNoteLayoutProblem =
  'folder' | 'no_year' | 'no_month' | 'no_day' | 'path';

/**
 * Whether a layout gives every date one valid note path.
 *
 * The folder must pass the folder rules of `files/path.ts` in its stored
 * spelling, the format must name one date, and the path of every date must
 * pass the note rules with no empty part and no space at the end of a part.
 */
export function dailyNoteLayoutProblem(
  layout: DailyNoteLayout,
): DailyNoteLayoutProblem | null {
  if (layout.folder !== '' && !isStoredFolderPath(layout.folder))
    return 'folder';
  const format = dateFormatProblem(layout.format);
  if (format !== null) return format;
  for (const date of sampleDates) {
    // Each part of the name is a name that a person could type: not empty,
    // and no space at either end, which the note name field refuses too.
    const name = formatDate(date, layout.format);
    if (name.split('/').some((part) => part === '' || part !== part.trim()))
      return 'path';
    const path = dailyNotePath(date, layout);
    const normalized = normalizePath(path);
    if (!normalized.ok || normalized.value !== path) return 'path';
  }
  return null;
}
