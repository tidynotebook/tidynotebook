import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  type RefObject,
} from 'react';
import { createSearchParams, useLocation, useSearchParams } from 'react-router';
import { addTaskReducer, closedAddTask } from './add-task.ts';
import { firstTyped } from './typed-ahead.ts';
import { changeNoticeMs } from './use-change-notice.ts';

/** The words of a new task that another page hands to the add line. */
export type NewTaskWords = {
  readonly title: string;
  readonly description: string;
  /** The shared item that the words came from. It waits until the save. */
  readonly sharedItem?: string;
};

const noTaskWords: NewTaskWords = { title: '', description: '' };

/** The words in the state of a history entry, which no address shows. */
function wordsOfState(state: unknown): NewTaskWords {
  if (state === null || typeof state !== 'object' || !('newTask' in state))
    return noTaskWords;
  const words = state.newTask;
  return words !== null &&
    typeof words === 'object' &&
    'title' in words &&
    typeof words.title === 'string' &&
    'description' in words &&
    typeof words.description === 'string'
    ? {
        title: words.title,
        description: words.description,
        ...('sharedItem' in words && typeof words.sharedItem === 'string'
          ? { sharedItem: words.sharedItem }
          : {}),
      }
    : noTaskWords;
}

/**
 * The add line of a list. The address opens it with `add` and fills its first
 * title with `title`, or its history entry holds the words. `offered` is false
 * for a list that takes no new task.
 */
export function useAddTask(
  offered: boolean,
  addButton: RefObject<HTMLButtonElement | null>,
) {
  const [query, setQuery] = useSearchParams();
  const location = useLocation();
  const navigation = location.key;
  const words = wordsOfState(location.state);
  const [state, send] = useReducer(addTaskReducer, {
    ...closedAddTask,
    open: offered && query.has('add'),
  });
  const { open, added, addedTo } = state;
  const typed = firstTyped(state.typed);
  const offeredWords =
    added === 0
      ? { ...words, title: query.get('title') ?? words.title }
      : noTaskWords;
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
    words: {
      ...offeredWords,
      title: offeredWords.title + typed.line,
      rest: typed.rest,
    },
    send,
    created: (typedNext: string) => {
      const { sharedItem } = words;
      if (added === 0 && sharedItem !== undefined) {
        void import('../../pwa/shared-item-saved.ts').then(
          ({ finishSharedItem }) => finishSharedItem(sharedItem),
        );
        // A reload must not offer the same words again.
        setQuery(query, { replace: true });
      }
      send({ type: 'added', typed: typedNext });
    },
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
