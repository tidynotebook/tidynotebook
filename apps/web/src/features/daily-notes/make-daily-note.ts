/** Finds or makes the note of a date that the list of the frame does not hold. */
import type { CalendarDate, DailyNoteSettings } from '@tidynotebook/core';
import { isLocalStorageError, type LocalStore } from '@tidynotebook/sync';
import {
  dailyNoteOf,
  dailyNoteProblems,
  type DailyNoteCandidate,
} from '../../lib/daily-note.ts';
import { readNoteText } from '../../shell/note-text.ts';
import { writeNewNote } from '../notes/create-workspace-note.ts';

type DailyNotePlace = {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  /** A person who can only read opens a note of a date and makes none. */
  readonly readOnly: boolean;
};

/**
 * The list of the frame is bounded, and a note of this device that no list has
 * read yet is still the note of its date. When there is none, the new note
 * takes the text of its template. The placeholders take the date and the name
 * of this note and the time of now, once, and the note stores the result.
 */
export async function localDailyNote(
  { store, accountId, workspaceId, readOnly }: DailyNotePlace,
  date: CalendarDate,
  settings: DailyNoteSettings,
  path: string,
  templateId: string | null,
): Promise<
  | { readonly fileId: string; readonly made: boolean }
  | { readonly problem: string }
> {
  const files = await store
    .listLocalFiles(accountId, workspaceId)
    .catch(() => []);
  const notes: readonly DailyNoteCandidate[] = files.filter(
    (file) => file.kind === 'note' && !file.deleted,
  );
  const found = dailyNoteOf(notes, date, settings);
  if (found !== null) return { fileId: found, made: false };
  if (readOnly) return { problem: dailyNoteProblems.readOnly };
  const text =
    templateId === null
      ? ''
      : await readNoteText(store, accountId, workspaceId, templateId).catch(
          () => null,
        );
  if (text === null) return { problem: dailyNoteProblems.template };
  try {
    const fileId = await writeNewNote(
      store,
      accountId,
      workspaceId,
      path,
      text,
      date,
    );
    return { fileId, made: true };
  } catch (failure: unknown) {
    return {
      problem:
        isLocalStorageError(failure) && failure.kind === 'quota'
          ? dailyNoteProblems.quota
          : dailyNoteProblems.write,
    };
  }
}
