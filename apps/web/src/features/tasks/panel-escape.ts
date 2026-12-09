/**
 * What Escape does on a task page after an open picker or menu has taken it.
 * The editor of a row closes itself first. In the side panel, Escape gives the
 * focus back to the task: to the editor when it is open, else to the row. In
 * the page, the next Escape clears the selection.
 */
export function panelEscapeTarget(place: {
  readonly inPanel: boolean;
  readonly inPage: boolean;
  readonly editorOpen: boolean;
}): 'editor' | 'row' | 'clear' | null {
  if (place.inPanel) return place.editorOpen ? 'editor' : 'row';
  if (place.inPage && !place.editorOpen) return 'clear';
  return null;
}
