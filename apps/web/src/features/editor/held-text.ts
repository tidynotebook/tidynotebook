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
import { hasUnwrittenWords, saveOpenNotes } from '../../lib/save-open-notes.ts';

/** How long text waits for its note to open. */
const heldTextLimitMs = 30_000;

type HeldText = {
  readonly fileId: string;
  readonly text: string;
  /** Hears once whether this device stored the note with the text. */
  readonly ended: (stored: boolean) => void;
};

let held: HeldText | null = null;

/** Drops the text that still waits. Its note never opened. */
export function dropHeldText(): void {
  const dropped = held;
  held = null;
  dropped?.ended(false);
}

/**
 * Holds text for the next open of one note, in place of an earlier one. The
 * answer says whether this device stored the note with the text.
 */
export function holdTextFor(fileId: string, text: string): Promise<boolean> {
  dropHeldText();
  return new Promise((resolve) => {
    const mine: HeldText = { fileId, text, ended: resolve };
    held = mine;
    setTimeout(() => {
      if (held === mine) dropHeldText();
    }, heldTextLimitMs);
  });
}

/** Stores the open note. The editor registers its save after this effect. */
async function storedNow(): Promise<boolean> {
  await Promise.resolve();
  await saveOpenNotes();
  return !hasUnwrittenWords();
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
    const { text, ended } = held;
    held = null;
    const { doc } = view.state;
    view.dispatch({ selection: { anchor: doc.length } });
    if (text !== '')
      insertText(view, `${blockBreakAfter(doc.toString())}${text}\n`);
    void storedNow().then(ended, () => ended(false));
  }, [viewRef, fileId, inputBlocked]);
}
