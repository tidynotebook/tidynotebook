import { useEffect, useState, type RefObject } from 'react';
import { useLocation } from 'react-router';
import {
  opensAtTextStart,
  typeEarlyWords,
  type EditorView,
} from '@tidynotebook/editor';
import { takesFocusOnOpen } from '../../lib/note-name-input.ts';
import { noteWordsFor, onNoteTyping } from '../../lib/note-typing.ts';
import { useFocusOnOpen } from './focus-on-open.ts';

const movesInText = /^(Arrow|Page|Home$|End$)/;

/**
 * Moves the caret into a note that a command opened, on a device with a
 * keyboard, and gives the note the words that the person typed before that.
 * The command can also name a note that is open already, so this hears each
 * change.
 */
export function useOpeningFocus(
  viewRef: RefObject<EditorView | null>,
  {
    fileId,
    readOnly,
    inputBlocked,
    focusText,
  }: {
    readonly fileId: string;
    readonly readOnly: boolean;
    readonly inputBlocked: boolean;
    readonly focusText: boolean;
  },
): void {
  const { key } = useLocation();
  // The focus of this opening goes to the text together with the words.
  const [keyWithWords] = useState(() =>
    noteWordsFor(fileId) === null ? null : key,
  );
  useFocusOnOpen(viewRef, focusText && key !== keyWithWords, inputBlocked);
  useEffect(() => {
    let isOpen = true;
    let later: ReturnType<typeof setTimeout> | undefined;
    const take = (): void => {
      const waiting = noteWordsFor(fileId);
      if (waiting === null) return;
      if (inputBlocked && !readOnly) return;
      void waiting.settled().then(() => {
        const view = viewRef.current;
        if (!isOpen || view === null) return;
        if (view.state.readOnly && !readOnly) return;
        clearTimeout(later);
        waiting.field.onkeydown = null;
        const keepsField =
          readOnly || !takesFocusOnOpen() || opensAtTextStart(view.state);
        const wait = keepsField ? waiting.firstKeyMs() : 0;
        if (wait > 0 && waiting.hasFocus()) {
          later = setTimeout(take, wait);
          waiting.field.onkeydown = (event) => {
            if (!movesInText.test(event.key)) return;
            event.preventDefault();
            waiting.take();
            view.focus();
            view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', event));
          };
          return;
        }
        if (readOnly) {
          waiting.refuse('You can only read this note.');
          return;
        }
        // No key can come between the end of the field and the focus of the
        // note, because all of this is one task.
        const hadFocus = waiting.hasFocus();
        const words = waiting.take();
        const isTyped = words !== '';
        if (isTyped) typeEarlyWords(view, words);
        if (hadFocus && (isTyped || takesFocusOnOpen())) view.focus();
      });
    };
    take();
    const stop = onNoteTyping(take);
    return () => {
      isOpen = false;
      clearTimeout(later);
      stop();
    };
  }, [viewRef, fileId, readOnly, inputBlocked]);
}
