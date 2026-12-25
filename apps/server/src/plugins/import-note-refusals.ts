import type { NoteRefusal } from '@tidynotebook/core';

/**
 * What a person reads when the grammar refuses one note of an import.
 *
 * The import checks every note before its first commit, so no file has an
 * identifier yet. The sentence names the note by its place in the zip file,
 * without the `.md` suffix, so the person can find it, and states what to
 * change in it.
 */
export const importNoteRefusals: Readonly<
  Record<NoteRefusal, (name: string) => string>
> = {
  note_too_large: (name) =>
    `The note "${name}" in the zip file is too large. Move some of its text to another note, then import again.`,
  note_too_deep: (name) =>
    `The note "${name}" in the zip file has too many levels of lists, quotes or HTML. Remove some levels, then import again.`,
  note_too_many_marks: (name) =>
    `A paragraph of the note "${name}" in the zip file has too many formatting marks. Divide the paragraph, then import again.`,
  note_too_many_cells: (name) =>
    `The tables of the note "${name}" in the zip file have too many cells. Move some rows to another note, then import again.`,
};
