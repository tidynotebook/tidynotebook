import { useEffect, useRef, type RefObject } from 'react';
import { useLocation } from 'react-router';
import type { EditorView } from '@tidynotebook/editor';
import { takesFocusOnOpen } from '../../lib/note-name-input.ts';

/**
 * Gives the focus to the text of a note that opens to write in it, on a device
 * with a keyboard.
 *
 * The browser gives no focus to text that takes no input, so the focus waits
 * while the note checks its copy. It stays with a control that the person moved
 * to in the meantime. Each opening asks one time, also for the open note.
 */
export function useFocusOnOpen(
  viewRef: RefObject<Pick<EditorView, 'focus'> | null>,
  focusText: boolean,
  inputBlocked: boolean,
): void {
  const { key } = useLocation();
  const waiting = useRef<{ readonly from: Element | null } | null>(null);
  useEffect(() => {
    waiting.current =
      focusText && takesFocusOnOpen() ? { from: document.activeElement } : null;
  }, [focusText, key]);
  useEffect(() => {
    if (inputBlocked || waiting.current === null) return;
    const { from } = waiting.current;
    waiting.current = null;
    const active = document.activeElement;
    if (active === from || active === null || active === document.body)
      viewRef.current?.focus();
  }, [viewRef, focusText, key, inputBlocked]);
}
