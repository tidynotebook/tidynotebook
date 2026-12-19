import { useEffect, useRef, type RefObject } from 'react';
import {
  setNoteLinkSource,
  type EditorView,
  type NoteLinkSource,
} from '@tidynotebook/editor';
import { useLocalLinkNotes } from '../../shell/files-context.ts';

export function useNoteLinkSource(
  workingCopyId: string,
  viewRef: RefObject<EditorView | null>,
  pathRef: { readonly current: string },
): void {
  const notes = useLocalLinkNotes();
  const previous = useRef<{ view: EditorView; source: NoteLinkSource } | null>(
    null,
  );
  useEffect(() => {
    const view = viewRef.current;
    if (view === null) return;
    const last = previous.current;
    if (
      last?.view === view &&
      last.source.notes.length === notes.length &&
      last.source.notes.every((note, i) => note.path === notes[i]?.path)
    )
      return;
    const source = {
      get currentPath() {
        return pathRef.current;
      },
      notes,
    };
    setNoteLinkSource(view, source);
    previous.current = { view, source };
  }, [notes, pathRef, viewRef, workingCopyId]);
}
