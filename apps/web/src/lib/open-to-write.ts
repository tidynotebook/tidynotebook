/**
 * The state of a history entry that opens a note to write in it. The text takes
 * the focus at the last place of the note, and the name stays as it is.
 */
export const openToWrite = {
  focusNoteText: true,
  selectNoteName: false,
} as const;
