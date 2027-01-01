import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import {
  setEditorReadOnly,
  taskBoxClassName,
  type EditorView,
} from '@tidynotebook/editor';
import {
  leaveCaret,
  readLeftCaret,
  textHasFocus,
  waitForInput,
} from './waiting-caret.ts';

/**
 * Opens and stops the input of the text, and keeps the caret of the person
 * through a time without input. Call it before the effect that makes the view.
 */
export function useNoteInput({
  viewRef,
  fileId,
  workingCopyId,
  inputBlocked,
}: {
  readonly viewRef: RefObject<EditorView | null>;
  readonly fileId: string;
  readonly workingCopyId: string;
  readonly inputBlocked: boolean;
}): void {
  // A view that stops its input loses the focus, so this reads it first.
  const hadFocusRef = useRef(false);
  useLayoutEffect(() => {
    const view = viewRef.current;
    hadFocusRef.current = view !== null && textHasFocus(view);
    if (view !== null) setEditorReadOnly(view, inputBlocked);
  }, [viewRef, inputBlocked]);

  // The editor before this one can have ended in the middle of the typing.
  useEffect(() => {
    const view = viewRef.current;
    const at = view === null ? null : readLeftCaret(fileId);
    if (view === null || at === null) return;
    // The person already worked in this text, so it keeps its open signs.
    const { head } = view.state.selection.main;
    view.dispatch({
      selection: { anchor: head || Math.min(at, view.state.doc.length) },
      userEvent: 'select.restore',
    });
    if (document.activeElement !== document.body) return;
    hadFocusRef.current = true;
    view.focus();
  }, [viewRef, fileId]);

  // The view opens its input in a layout effect, so it takes the focus here.
  useEffect(() => {
    const view = viewRef.current;
    if (view === null || !inputBlocked) return undefined;
    // A touch gives the focus to a part of the page that holds the text.
    const end = waitForInput(
      view,
      () => document.activeElement?.contains(view.contentDOM) ?? true,
      (pressed) =>
        pressed instanceof Element &&
        pressed.closest(`.${taskBoxClassName}`) !== null,
      hadFocusRef.current,
    );
    const isOpen = () => viewRef.current === view;
    return () => {
      const waits = end(isOpen());
      if (waits && !isOpen())
        leaveCaret({ fileId, at: view.state.selection.main.head });
    };
  }, [viewRef, fileId, workingCopyId, inputBlocked]);
}
