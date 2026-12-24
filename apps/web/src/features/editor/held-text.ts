/**
 * Text that waits for one note to open, and goes to its end.
 *
 * The open editor takes the text as one edit of the person, so it saves, syncs
 * and undoes like typed words, and the text that another device wrote stays.
 * An empty text only puts the caret at the end, so a new note that starts with
 * a picture or a link shows it and not its source.
 */
import { useEffect, type RefObject } from 'react';
import { insertText, type EditorView } from '@tidynotebook/editor';

type HeldText = {
  readonly fileId: string;
  readonly text: string;
  /** Runs when the text is in the note. */
  readonly taken?: () => void;
};

let held: HeldText | null = null;

/** Holds text for the next open of one note, in place of an earlier one. */
export function holdTextFor(next: HeldText | null): void {
  held = next;
}

/** What goes between the end of a note and a new block. */
export function blockBreakAfter(text: string): string {
  if (text.trim() === '') return '';
  return text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
}

/** Adds the held text of the note when its editor takes input. */
export function useHeldText(
  viewRef: RefObject<EditorView | null>,
  fileId: string,
  inputBlocked: boolean,
): void {
  useEffect(() => {
    const view = viewRef.current;
    if (view === null || inputBlocked || held?.fileId !== fileId) return;
    const { text, taken } = held;
    held = null;
    const { doc } = view.state;
    view.dispatch({ selection: { anchor: doc.length } });
    if (text !== '')
      insertText(view, `${blockBreakAfter(doc.toString())}${text}\n`);
    taken?.();
  }, [viewRef, fileId, inputBlocked]);
}
