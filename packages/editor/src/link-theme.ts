/** A link states itself with the accent text color and a quiet underline. */
export const linkStyle = {
  // The underline at full strength competes with the word, so it takes a
  // share of the same color, which is one value derived from the palette
  // and never a color of its own.
  '.cm-np-link': {
    color: 'var(--notes-accent-text)',
    textDecorationLine: 'underline',
    textDecorationColor:
      'color-mix(in srgb, var(--notes-accent-text) 35%, transparent)',
    textUnderlineOffset: '3px',
    // A plain click on a link opens it, so the pointer says so before the
    // click. It is the one place in a note that leaves the text cursor.
    cursor: 'pointer',
  },
  // A link the selection touches shows its source. The person is editing
  // that link now, so a click places the caret and the cursor says so.
  // `live-preview/links.ts` adds this class from the same reveal rule that shows
  // the source, so the cursor and the click cannot disagree.
  '.cm-np-link-open': { cursor: 'text' },
  '.cm-np-link .cm-np-bold': { color: 'inherit' },
  // The accent text is too weak on the fill of a mark, so a link in a mark
  // takes the ink and keeps its underline.
  '.cm-np-html-mark .cm-np-link': { color: 'inherit' },
};
