import type { MemberSettingsState } from '../../lib/member-settings.ts';
import type { DailyNoteSettings, CalendarDate } from '@tidynotebook/core';
import { createContext, useContext } from 'react';

/** Where the settings of the member stand. */
export type DailyNoteSettingsState = MemberSettingsState<DailyNoteSettings>;

/** Hears which note opens. An answer of false stops the opening. */
export type DailyNoteListener = (
  fileId: string,
  path: string,
) => boolean | void;

/** What the frame and the Daily notes page read. */
export type DailyNotesValue = {
  readonly settings: DailyNoteSettingsState;
  /**
   * Stores new settings. The visible choice moves at once. The answer is the
   * problem of this change, or null.
   */
  readonly save: (next: DailyNoteSettings) => Promise<string | null>;
  /** Why the last change of a setting did not reach the server. */
  readonly saveProblem: string | null;
  /**
   * Opens the note of a date, and makes it first when there is none.
   * `opening` hears which note it is and its path, before the note opens. The
   * answer says whether the note opened.
   */
  readonly open: (
    date: CalendarDate,
    opening?: DailyNoteListener,
  ) => Promise<boolean>;
  /** Drops an open that still waits for the settings or the notes. */
  readonly cancel: () => void;
  /** True while the note list that a lookup needs is still loading. */
  readonly waiting: boolean;
  /** Why the last open did not happen. */
  readonly openProblem: string | null;
};

export const DailyNotesContext = createContext<DailyNotesValue>({
  settings: { status: 'loading' },
  save: () => Promise.resolve(null),
  saveProblem: null,
  open: () => Promise.resolve(false),
  cancel: () => {},
  waiting: true,
  openProblem: null,
});

/** Reads the daily notes of the open workspace. */
export function useDailyNotes(): DailyNotesValue {
  return useContext(DailyNotesContext);
}
