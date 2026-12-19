import type { MemberSettingsState } from '../../lib/member-settings.ts';
import type { DailyNoteSettings, CalendarDate } from '@tidynotebook/core';
import { createContext, useContext } from 'react';

/** Where the settings of the member stand. */
export type DailyNoteSettingsState = MemberSettingsState<DailyNoteSettings>;

/** What the frame and the Daily notes page read. */
export type DailyNotesValue = {
  readonly settings: DailyNoteSettingsState;
  /** Stores new settings. The visible choice moves at once. */
  readonly save: (next: DailyNoteSettings) => void;
  /** Why the last change of a setting did not reach the server. */
  readonly saveProblem: string | null;
  /** Opens the note of a date, and makes it first when there is none. */
  readonly open: (date: CalendarDate) => void;
  /** True while the note list that a lookup needs is still loading. */
  readonly waiting: boolean;
  /** Why the last open did not happen. */
  readonly openProblem: string | null;
};

export const DailyNotesContext = createContext<DailyNotesValue>({
  settings: { status: 'loading' },
  save: () => {},
  saveProblem: null,
  open: () => {},
  waiting: true,
  openProblem: null,
});

/** Reads the daily notes of the open workspace. */
export function useDailyNotes(): DailyNotesValue {
  return useContext(DailyNotesContext);
}
