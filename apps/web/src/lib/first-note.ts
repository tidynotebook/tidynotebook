import { legacyWelcomeNotePath, welcomeNotePath } from '@tidynotebook/core';
import type { NoteSummary } from './note-list.ts';

export function hasOnlyWelcomeNote(notes: readonly NoteSummary[]): boolean {
  const [note] = notes;
  return (
    notes.length === 1 &&
    note !== undefined &&
    (note.path === welcomeNotePath || note.path === legacyWelcomeNotePath) &&
    note.createdAt === note.updatedAt &&
    !note.localOnly &&
    !note.unsent
  );
}
