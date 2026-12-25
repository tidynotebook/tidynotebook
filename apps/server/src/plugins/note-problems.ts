/** What a person reads when the text of a note cannot be saved. */
export const noteTitles = {
  heading_not_found:
    'The note has no such heading, or has it more than one time. Nothing was changed.',
  // The web names the same causes in the same words when it keeps a refused
  // save (`apps/web/src/lib/parked-saves.ts`).
  note_too_large:
    'This note is too large. Move some of its text to another note.',
  note_too_deep:
    'This note nests too deeply. Remove some levels of lists, quotes or HTML.',
  note_too_many_marks:
    'A paragraph of this note has too many formatting marks. Divide the paragraph.',
  note_too_many_cells:
    'The tables of this note have too many cells. Move some rows to another note.',
} as const;

export const noteStatus = {
  heading_not_found: { status: 422, code: 'heading_not_found' },
  note_too_large: { status: 422, code: 'unrenderable_note' },
  note_too_deep: { status: 422, code: 'unrenderable_note' },
  note_too_many_marks: { status: 422, code: 'unrenderable_note' },
  note_too_many_cells: { status: 422, code: 'unrenderable_note' },
} as const;
