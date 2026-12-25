import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import {
  Button,
  Card,
  Inline,
  Stack,
  inlineTextAreaClassName,
  taskRowEditClassNames,
  taskTitleMatchClasses,
} from '@tidynotebook/ui';
import type { Task } from '@tidynotebook/core';
import { takeComingTask, taskWordsWait } from './coming-task.ts';
import { TaskCheck } from './task-facts.tsx';
import { mayTakeFocus } from './task-focus.ts';
import { taskTextFieldClassName } from './title-field-classes.ts';

/** The text of the small editor, for the full one in its place. */
export type EarlyText = {
  readonly text: string;
  readonly from: number;
  readonly to: number;
};

/** Keeps the focus after a double press on "Add task", which is gone then. */
function useDoublePress(field: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const again = (event: MouseEvent) => {
      if (event.detail > 1) field.current?.focus();
    };
    document.addEventListener('click', again);
    return () => document.removeEventListener('click', again);
  }, [field]);
}

/**
 * The name field of a task while the code of the full editor loads. It is
 * there at once, so the keys of a person have a place, and Enter adds a task.
 */
export function EarlyEditor({
  task,
  words,
  focus,
  load,
  isReady,
  ready,
  enter,
  close,
}: {
  /** The task of the row, or nothing for a new task. */
  task?: Task;
  /** The first words of the field. */
  words: string;
  /** Whether the field takes the focus, so a touch opens no keyboard. */
  focus: boolean;
  load: () => void;
  /** Whether the full editor can take the place of this one. */
  isReady: boolean;
  ready: (typed: EarlyText) => void;
  /** Enter ends each of the lines. */
  enter: (lines: readonly string[]) => void;
  close: (restoreFocus: boolean) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(words);
  const [isComposing, setComposing] = useState(false);
  // The words of a command in the search come first.
  const [waits, setWaits] = useState(() => !task && taskWordsWait());

  function add() {
    if (!text.trim()) return;
    if (!task) setText('');
    enter([text]);
  }
  const take = useEffectEvent(async (isOpen: () => boolean) => {
    if (!waits) return;
    const { text: typed, isLeft, hadFocus } = await takeComingTask(!words);
    if (!isOpen()) return;
    const lines = (words + typed).split('\n');
    const last = lines.pop() ?? '';
    if (lines.length) enter(lines);
    if (isLeft) {
      close(false);
      return;
    }
    // The page shows no state between this one and the full editor.
    flushSync(() => {
      setText(last);
      setWaits(false);
    });
    if (hadFocus) field.current?.focus();
  });
  const place = useEffectEvent(() => {
    if (focus && mayTakeFocus()) field.current?.focus();
    field.current?.setSelectionRange(words.length, words.length);
  });
  useLayoutEffect(() => {
    let open = true;
    place();
    void take(() => open);
    return () => {
      open = false;
    };
  }, []);
  const replace = useEffectEvent(() => {
    const { selectionStart = 0, selectionEnd = 0 } = field.current ?? {};
    ready({ text, from: selectionStart, to: selectionEnd });
  });
  const canReplace = isReady && !waits && !isComposing;
  useLayoutEffect(() => {
    if (canReplace) replace();
  }, [canReplace]);
  const start = useEffectEvent(load);
  useEffect(() => start(), []);
  useDoublePress(field);

  return (
    <Card
      as="form"
      id={task ? undefined : 'task-line'}
      aria-label={task ? 'Edit task' : 'New task'}
      className={task && taskRowEditClassNames.card}
      data-unsaved={(task && text !== words) || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close(true);
        } else if (event.key === 'Enter' && event.target === field.current) {
          event.preventDefault();
          if (!event.repeat) add();
        }
      }}
    >
      <Inline
        gap={3}
        align="start"
        padX={task ? undefined : 3}
        padY={task ? undefined : 1}
        className={task && taskRowEditClassNames.text}
      >
        {task && (
          <span className={taskRowEditClassNames.check}>
            <TaskCheck task={task} completed={false} disabled change={add} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className={taskTextFieldClassName}>
            <div aria-hidden="true" className={taskTitleMatchClasses.mirror}>
              {text}
            </div>
            <textarea
              ref={field}
              id={task ? 'task-edit-title' : 'task-title'}
              rows={1}
              autoComplete="off"
              enterKeyHint="done"
              aria-label="Task name"
              aria-required="true"
              placeholder="Task name"
              value={text}
              className={inlineTextAreaClassName('title')}
              onCompositionStart={() => setComposing(true)}
              // Safari changes the value after this event.
              onCompositionEnd={() => setTimeout(() => setComposing(false), 0)}
              onChange={({ currentTarget, nativeEvent }) => {
                // Some virtual keyboards send a line break with no Enter key.
                if (
                  'inputType' in nativeEvent &&
                  nativeEvent.inputType === 'insertLineBreak'
                )
                  add();
                else setText(currentTarget.value.replace(/[\r\n]+/g, ' '));
              }}
            />
          </div>
        </div>
      </Inline>
      <Stack gap={0} className="min-h-24" />
      <Inline gap={2} pad={2} justify="end">
        <Button variant="ghost" onClick={() => close(true)}>
          Cancel
        </Button>
        <Button type="submit" disabled={!text.trim()}>
          {task ? 'Save' : 'Add task'}
        </Button>
      </Inline>
    </Card>
  );
}
