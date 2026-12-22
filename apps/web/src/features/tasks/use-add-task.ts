import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  type RefObject,
} from 'react';
import { createSearchParams, useLocation, useSearchParams } from 'react-router';
import { addTaskReducer, closedAddTask } from './add-task.ts';
import { changeNoticeMs } from './use-change-notice.ts';

/**
 * The add line of a list. The address opens it with `add` and fills its first
 * title with `title`. `offered` is false for a list that takes no new task.
 */
export function useAddTask(
  offered: boolean,
  addButton: RefObject<HTMLButtonElement | null>,
) {
  const [query, setQuery] = useSearchParams();
  const { key: navigation } = useLocation();
  const [state, send] = useReducer(addTaskReducer, {
    ...closedAddTask,
    open: offered && query.has('add'),
  });
  const { open, added, addedTo } = state;
  useEffect(() => {
    if (!addedTo) return;
    const timeout = window.setTimeout(
      () => send({ type: 'noticeEnded' }),
      changeNoticeMs,
    );
    return () => window.clearTimeout(timeout);
  }, [addedTo]);
  const restoreFocus = useRef(false);
  useLayoutEffect(() => {
    if (open || !restoreFocus.current) return;
    restoreFocus.current = false;
    addButton.current?.focus();
  }, [open, addButton]);
  useEffect(() => {
    if (!offered || !query.has('add')) return;
    send({ type: 'open' });
    document.getElementById('task-title')?.focus();
  }, [offered, query, navigation]);
  return {
    ...state,
    title: added === 0 ? (query.get('title') ?? '') : '',
    send,
    close: (focusButton: boolean) => {
      restoreFocus.current = focusButton;
      send({ type: 'close' });
      if (!query.has('add')) return;
      const next = createSearchParams(query);
      next.delete('add');
      next.delete('title');
      setQuery(next, { replace: true });
    },
  };
}
