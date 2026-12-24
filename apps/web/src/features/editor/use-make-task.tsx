import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { outlineOf, taskLines, type EditorView } from '@tidynotebook/editor';
import type { LocalStore } from '@tidynotebook/sync';
import type { MadeNoteTasks } from '../tasks/make-note-tasks.ts';
import { useMakeNoteTasks } from '../tasks/use-make-note-tasks.ts';
import { headingLinks } from '../../lib/heading-link.ts';
import { isMakeTaskKey } from '../../lib/make-task-key.ts';
import { MakeTaskToast } from './make-task-toast.tsx';

const lineLimit = 50;

/** Makes a task from the line at the cursor, by command or by its key. */
export function useMakeTask(
  viewRef: RefObject<EditorView | null>,
  source: {
    readonly store: LocalStore;
    readonly workspaceId: string;
    readonly fileId: string;
  },
  blocked: boolean,
): { readonly run: () => void; readonly toast: ReactNode } {
  const { store, workspaceId, fileId } = source;
  const make = useMakeNoteTasks(store, workspaceId, fileId);
  const [notice, setNotice] = useState<MadeNoteTasks | null>(null);

  const run = useCallback((): void => {
    const view = viewRef.current;
    if (view === null) return;
    const lines = taskLines(view.state);
    const state = (message: string) =>
      setNotice({ message, path: null, undo: null });
    if (lines.length === 0)
      state('Put the cursor on a line with open text to make a task from it.');
    else if (lines.length > lineLimit)
      state(`Select ${String(lineLimit)} lines or fewer.`);
    else {
      const links = headingLinks(outlineOf(view.state));
      const withHeading = lines.map(({ from, text }) => ({
        text,
        fragment:
          links.findLast(({ heading }) => heading.from <= from)?.fragment ?? '',
      }));
      void make(withHeading).then((made) => made && setNotice(made));
    }
  }, [viewRef, make]);

  useEffect(() => {
    if (blocked) return;
    function onKeyDown(event: KeyboardEvent) {
      if (
        !isMakeTaskKey(event) ||
        !(event.target instanceof Node) ||
        !viewRef.current?.contentDOM.contains(event.target)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      run();
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [viewRef, run, blocked]);

  return {
    run,
    toast: notice && <MakeTaskToast notice={notice} change={setNotice} />,
  };
}
