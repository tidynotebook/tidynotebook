import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { flushSync } from 'react-dom';
import { isTouchInput } from '@tidynotebook/ui';
import { joinTyped, typedAfter } from './typed-ahead.ts';

/**
 * Keeps what a person types for the next task during the save of this one.
 * The name field stays in its place until the save ends, so the text goes to
 * the end of its line. The next editor then starts with it.
 */
export function useTypedAhead({
  line,
  setLine,
  field,
  rest,
  ready,
  add,
  created,
  close,
}: {
  line: string;
  setLine: Dispatch<SetStateAction<string>>;
  field: RefObject<HTMLTextAreaElement | null>;
  /** The text after the first Enter, which came before this editor. */
  rest: string | null;
  ready: boolean;
  /** Starts the save of the line, when it can be a task. */
  add: () => void;
  created: (typed: string) => void;
  close: (restoreFocus: boolean) => void;
}) {
  const newest = useRef(line);
  newest.current = line;
  const saving = useRef<string | null>(null);
  const leaves = useRef(false);
  const placed = useRef(false);

  const addFirst = useEffectEvent(() => {
    if (rest === null || placed.current) return;
    placed.current = true;
    add();
    setLine(saving.current === null ? joinTyped(line, rest) : line + rest);
  });
  // A key can come before an effect that runs after the paint.
  useLayoutEffect(() => {
    if (ready) addFirst();
  }, [ready]);

  const words = () =>
    saving.current === null
      ? newest.current
      : joinTyped(saving.current, typedAfter(saving.current, newest.current));
  return {
    /** All the text, also of a task that is not saved yet. */
    words,
    /** Enter during a save: the text after the saved line is a task too. */
    enter: () => setLine((text) => text + '\n'),
    /** Escape during a save: the line closes after it. */
    leave: () => {
      leaves.current = true;
    },
    start: () => {
      saving.current = newest.current;
      leaves.current = false;
      const input = field.current;
      if (
        !input ||
        (isTouchInput() &&
          !(document.activeElement instanceof HTMLTextAreaElement))
      )
        return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    },
    saved: () => {
      const typed = typedAfter(saving.current ?? '', newest.current);
      saving.current = null;
      // No key can come between the last read of the line and the next field.
      flushSync(() => created(leaves.current ? '' : typed));
      if (leaves.current) close(true);
    },
    failed: () => {
      const text = words();
      const isInWord = /\S$/.test(
        typedAfter(saving.current ?? '', newest.current),
      );
      saving.current = null;
      // What the person types next must not join the last word of the task.
      setLine(isInWord ? text : text + ' ');
    },
  };
}
