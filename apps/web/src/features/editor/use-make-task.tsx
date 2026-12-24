import {
  useCallback,
  useEffect,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { Link } from 'react-router';
import { outlineOf, taskLines, type EditorView } from '@tidynotebook/editor';
import type { LocalStore } from '@tidynotebook/sync';
import { Button, Toast, buttonClassName } from '@tidynotebook/ui';
import type { MadeNoteTasks } from '../tasks/make-note-tasks.ts';
import { useMakeNoteTasks } from '../tasks/use-make-note-tasks.ts';
import { headingLinks } from '../../lib/heading-link.ts';

const noticeMs = 8000;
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
      void make(withHeading).then(setNotice);
    }
  }, [viewRef, make]);

  useEffect(() => {
    if (blocked) return;
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.key !== 'Enter' ||
        !event.shiftKey ||
        event.altKey ||
        event.metaKey === event.ctrlKey ||
        event.isComposing ||
        event.repeat ||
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

function MakeTaskToast({
  notice,
  change,
}: {
  notice: MadeNoteTasks;
  change: (next: MadeNoteTasks | null) => void;
}) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => change(null), noticeMs);
    return () => window.clearTimeout(timer);
  }, [notice, held, change]);
  const { undo, path, message } = notice;
  return (
    <Toast
      message={message}
      onDismiss={() => change(null)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      onPointerEnter={(event) => setHeld(event.pointerType !== 'touch')}
      onPointerLeave={() => setHeld(false)}
    >
      {path !== null && (
        <>
          {undo && (
            <Button
              variant="secondary"
              size="compact"
              onClick={() => {
                void undo().then(
                  () => change(null),
                  () =>
                    change({
                      ...notice,
                      message: 'The task is still there. Try again.',
                    }),
                );
              }}
            >
              Undo
            </Button>
          )}
          <Link
            to={path}
            className={buttonClassName({
              variant: 'secondary',
              size: 'compact',
            })}
          >
            Open
          </Link>
        </>
      )}
    </Toast>
  );
}
