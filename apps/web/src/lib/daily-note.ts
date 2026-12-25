/**
 * What the daily notes of a workspace are on this device.
 *
 * A daily note is the note at the dated path of `@tidynotebook/core`, so every
 * rule here reads the note list that the frame already holds: which note is
 * the note of a date, which days of a month have one, which note is the
 * template, and whether the note of today opens at start. The settings live
 * on the server, and this device keeps the last answer in browser settings
 * for a start with no connection, which is why the parse of that copy is here
 * too. Everything is pure, so the rules are tested without a browser.
 */
import {
  calendarClockAt,
  cleanFolderPath,
  dailyNoteDate,
  dailyNoteLayoutProblem,
  dailyNotePath,
  defaultDailyNoteLayout,
  type CalendarDate,
  type DailyNoteLayout,
  type DailyNoteLayoutProblem,
  type DailyNoteSettings,
  type StartView,
} from '@tidynotebook/core';
import type { CalendarMonth } from './calendar-month.ts';
import { cachedObject, memberSettingsKey } from './member-settings.ts';
import { baseNameOf, displayNoteName, folderOf } from './note-name.ts';

/** The date of an instant in the calendar of this device. */
export function dateOfInstant(instant: Date): CalendarDate {
  return calendarClockAt(instant).date;
}

/** The facts of a note that these rules read. */
export type DailyNoteCandidate = {
  readonly fileId: string;
  readonly path: string;
};

/** The note of one date, or `null` when the workspace holds none. */
export function dailyNoteOf(
  notes: readonly DailyNoteCandidate[],
  date: CalendarDate,
  layout: DailyNoteLayout,
): string | null {
  const path = dailyNotePath(date, layout);
  return notes.find((note) => note.path === path)?.fileId ?? null;
}

/** The days of one month that hold a daily note. */
export function daysWithNotes(
  notes: readonly DailyNoteCandidate[],
  month: CalendarMonth,
  layout: DailyNoteLayout,
): ReadonlySet<number> {
  const days = new Set<number>();
  for (const note of notes) {
    const date = dailyNoteDate(note.path, layout);
    if (date !== null && date.year === month.year && date.month === month.month)
      days.add(date.day);
  }
  return days;
}

/**
 * The template that a new daily note takes now, or `null` for none.
 *
 * The stored template counts only while it is a live note of the list. A
 * template in Trash reads as no template until a restore brings it back, and
 * the stored reference stays.
 */
export function effectiveTemplateId(
  settings: DailyNoteSettings,
  notes: readonly DailyNoteCandidate[],
): string | null {
  const id = settings.templateFileId;
  return id !== null && notes.some((note) => note.fileId === id) ? id : null;
}

/** One choice of the template field, the shape a select option takes. */
export type TemplateChoice = {
  readonly value: string;
  readonly label: string;
};

/** The value of the template choice that names no template. */
export const noTemplateValue = '';

/**
 * The choices of the template field: no template, then every note.
 *
 * A note reads by its name, and by its folder when it has one, the way the
 * note list names it to a screen reader. The notes sort by that label, so a
 * person finds a name where they expect it.
 */
export function templateChoices(
  notes: readonly DailyNoteCandidate[],
): readonly TemplateChoice[] {
  const collator = new Intl.Collator(undefined, { sensitivity: 'base' });
  const rows = notes
    .map((note) => {
      const name = displayNoteName(baseNameOf(note.path));
      const folder = folderOf(note.path);
      return {
        value: note.fileId,
        label: folder === '' ? name : `${name}, in ${folder}`,
      };
    })
    .sort((left, right) => collator.compare(left.label, right.label));
  return [{ value: noTemplateValue, label: 'No template' }, ...rows];
}

/** The template that one value of the template field names. */
export function templateOfChoice(value: string): string | null {
  return value === noTemplateValue ? null : value;
}

/**
 * Whether the note of today opens now, at the start of the application.
 *
 * It opens once for each load, when the setting is on, when the first page of
 * the frame was the note list, and when the person has not moved since. An
 * address of a note or of another page opens what it names.
 */
export function opensTodayAtStart(input: {
  readonly openOnStart: boolean;
  readonly startedOnNoteList: boolean;
  readonly stillOnStart: boolean;
}): boolean {
  return input.openOnStart && input.startedOnNoteList && input.stillOnStart;
}

/** The path inside a workspace that opens first for a start view. */
export function startPath(startView: StartView | null | undefined): string {
  return startView === 'notes' || startView === 'daily-note'
    ? '/'
    : '/tasks/today';
}

/**
 * Whether the start opens the note of today. An account that never chose a
 * start view follows the older daily note setting of the workspace.
 */
export function startOpensDailyNote(
  startView: StartView | null | undefined,
  workspaceOpenOnStart: boolean,
): boolean {
  return (
    startView === 'daily-note' || (startView == null && workspaceOpenOnStart)
  );
}

/**
 * The start view in force: the choice of the account, or before one, what the
 * older daily note switch of the workspace opens.
 */
export function effectiveStartView(
  startView: StartView | null | undefined,
  workspaceOpenOnStart: boolean,
): StartView {
  return (
    startView ??
    (startOpensDailyNote(null, workspaceOpenOnStart) ? 'daily-note' : 'tasks')
  );
}

/**
 * Marks the history entry of an application launch. The value changes with
 * each page load, so a reload of that entry is not a launch again.
 */
export const applicationLaunch = Math.random().toString(36).slice(2);

/** Whether a history state marks the launch of this page load. */
export function isApplicationLaunch(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    'applicationStart' in state &&
    state.applicationStart === applicationLaunch
  );
}

/** Whether an address that names no workspace opens the start view. */
export function opensStartView(address: {
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
}): boolean {
  return (
    address.pathname === '/' && address.search === '' && address.hash === ''
  );
}

/**
 * Whether the first page is a bare launch on the note list, where the note
 * of today may open. An address with a search or a hash is a deep link, and a
 * direct link to a page is not a launch.
 */
export function launchedOnNoteList(first: {
  readonly page: string | null;
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly applicationStart: boolean;
}): boolean {
  return (
    first.applicationStart &&
    first.search === '' &&
    first.hash === '' &&
    (first.page === 'notes' || first.pathname.endsWith('/tasks/today'))
  );
}

/** The name of the daily note settings in their browser settings key. */
export const dailyNoteSettingsName = 'daily-notes';

/** The text that this device keeps for one answer of the server. */
export function formatCachedSettings(settings: DailyNoteSettings): string {
  return JSON.stringify({
    templateFileId: settings.templateFileId,
    openOnStart: settings.openOnStart,
    folder: settings.folder,
    format: settings.format,
  });
}

/** The settings of a cached copy, or `null` when the copy does not parse. */
export function parseCachedSettings(
  source: string | null,
): DailyNoteSettings | null {
  const row = cachedObject(source);
  if (row === null) return null;
  const templateFileId = row['templateFileId'];
  const openOnStart = row['openOnStart'];
  const folder = row['folder'];
  const format = row['format'];
  if (typeof openOnStart !== 'boolean') return null;
  if (templateFileId !== null && typeof templateFileId !== 'string')
    return null;
  // A copy from an earlier release holds no layout, and a layout that the
  // server would not store is no copy of an answer.
  if (typeof folder !== 'string' || typeof format !== 'string') return null;
  return { templateFileId, openOnStart, folder, format };
}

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
 * What a person reads when a daily note does not open, one sentence for one
 * cause. Each one states what happened and what to do next.
 */
export const dailyNoteProblems = {
  storage: 'Local storage is unavailable, so the daily note cannot open.',
  settings:
    'The daily note settings did not load, so the note was not made. Connect to the internet and try again.',
  template:
    'The template is not on this device, so the note was not made. Connect to the internet and try again.',
  quota:
    'This device is full, so the note was not made. Free space and try again.',
  write: 'The note could not be made on this device.',
  templateRefused: 'That note cannot be the template. Choose another note.',
} as const;

/**
 * What a person reads when the server refused a change of a setting.
 *
 * The server answers `not_found` for a template that is no live note of the
 * workspace, which has its own sentence. Every other refusal takes the one
 * sentence of the problem that the caller already chose.
 */
export function settingsProblem(status: number, general: string): string {
  return status === 404 ? dailyNoteProblems.templateRefused : general;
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
