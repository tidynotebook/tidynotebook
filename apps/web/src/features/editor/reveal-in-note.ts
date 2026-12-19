import { EditorView } from '@tidynotebook/editor';
import { activeNoteAnchor } from '../../lib/active-note.ts';

/** The Outline puts its heading at the top, within the editor scroll margins. */
export function revealInNote(view: EditorView, position: number): void {
  const anchor = activeNoteAnchor(position, view.state.doc.length);
  view.dispatch({
    selection: { anchor },
    effects: EditorView.scrollIntoView(anchor, { y: 'start' }),
  });
  view.focus();
}
