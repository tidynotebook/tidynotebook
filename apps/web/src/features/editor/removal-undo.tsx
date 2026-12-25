import { Button, Toast } from '@tidynotebook/ui';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { runHistoryAction, type EditorView } from '@tidynotebook/editor';
import { copyNoticeMs } from '../../lib/copy-note.ts';

type Removal = { readonly message: string; readonly run: () => void };

/** Offer the existing editor Undo only while this removal is still latest. */
export function useRemovalUndo(viewRef: RefObject<EditorView | null>): {
  readonly clear: () => void;
  readonly removed: (message: string) => void;
  readonly toast: ReactNode;
} {
  const [notice, setNotice] = useState<Removal | null>(null);
  const current = useRef<Removal | null>(null);
  /** Remove the Undo notice and its action. */
  const clear = useCallback((): void => {
    if (current.current === null) return;
    current.current = null;
    setNotice(null);
  }, []);
  /** Offer Undo while the document is unchanged after the removal. */
  const removed = useCallback(
    (message: string): void => {
      const view = viewRef.current;
      if (view === null) return;
      const after = view.state.doc;
      const next = {
        message,
        run: (): void => {
          if (viewRef.current === view && view.state.doc === after)
            runHistoryAction(view, 'undo');
          clear();
        },
      };
      current.current = next;
      setNotice(next);
    },
    [viewRef, clear],
  );
  useEffect(() => {
    if (notice === null) return;
    const timer = window.setTimeout(clear, copyNoticeMs);
    return () => window.clearTimeout(timer);
  }, [notice, clear]);
  return {
    clear,
    removed,
    toast:
      notice === null ? null : (
        <Toast message={notice.message} onDismiss={clear}>
          <Button variant="secondary" size="compact" onClick={notice.run}>
            Undo
          </Button>
        </Toast>
      ),
  };
}
