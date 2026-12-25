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
import { isTaskComing, strandText, takeComingTask } from './coming-task.ts';
import type { TaskPlace } from './unsaved-tasks.ts';
import { TaskCheck } from './task-facts.tsx';
import { mayTakeFocus } from './task-focus.ts';
import { DescriptionField } from './description-field.tsx';
import { editorCard } from './editor-card.ts';
import { taskTextFieldClassName } from './title-field-classes.ts';

/** The text of the small editor, for the full one in its place. */
export type EarlyText = {
  readonly text: string;
  readonly description: string;
  /** Whether the person types the description, so the caret is there. */
  readonly inDescription: boolean;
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

type Words = { readonly title: string; readonly description: string };

/** The two fields of the small editor. */
function useTypedText(words: Words) {
  const field = useRef<HTMLTextAreaElement>(null);
  const details = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(words.title);
  const [description, setDescription] = useState(words.description);
  return {
    field,
    details,
    text,
    description,
    setText,
    setDescription,
    typed: (): EarlyText => {
      const inDescription = document.activeElement === details.current;
      const { selectionStart = 0, selectionEnd = 0 } =
        (inDescription ? details : field).current ?? {};
      return {
        text,
        description,
        inDescription,
        from: selectionStart,
        to: selectionEnd,
      };
    },
  };
}

/** The name, with no marks on its dates. */
function EarlyName({
  id,
  field,
  text,
  change,
  enter,
}: {
  id: string;
  field: RefObject<HTMLTextAreaElement | null>;
  text: string;
  change: (text: string) => void;
  enter: () => void;
}) {
  return (
    <div className={taskTextFieldClassName}>
      <div aria-hidden="true" className={taskTitleMatchClasses.mirror}>
        {text}
      </div>
      <textarea
        ref={field}
        id={id}
        rows={1}
        autoComplete="off"
        enterKeyHint="done"
        aria-label="Task name"
        aria-required="true"
        placeholder="Task name"
        value={text}
        className={inlineTextAreaClassName('title')}
        onChange={({ currentTarget, nativeEvent }) => {
          // Some virtual keyboards send a line break with no Enter key.
          if (
            'inputType' in nativeEvent &&
            nativeEvent.inputType === 'insertLineBreak'
          )
            enter();
          else change(currentTarget.value.replace(/[\r\n]+/g, ' '));
        }}
      />
    </div>
  );
}

function EarlyButtons({
  task,
  canSave,
  cancel,
}: {
  task: Task | undefined;
  canSave: boolean;
  cancel: () => void;
}) {
  return (
    <>
      {/* The options of the full editor have their own line on a phone. */}
      <Inline padY={task ? { fine: 1, coarse: 0 } : 1} className="md:hidden">
        <div className="h-7 coarse:h-touch-target" />
      </Inline>
      <Inline gap={2} pad={2} justify="end" className="md:grow">
        <Button variant="ghost" onClick={cancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!canSave}>
          {task ? 'Save' : 'Add task'}
        </Button>
      </Inline>
    </>
  );
}

/**
 * The name field of a task while the code of the full editor loads. It is
 * there at once, so the keys of a person have a place, and Enter adds a task.
 */
export function EarlyEditor({
  task,
  place,
  words,
  focus,
  load,
  isReady,
  ready,
  enter,
  leave,
  close,
}: {
  /** The task of the row, or nothing for a new task. */
  task?: Task;
  place: TaskPlace;
  /** The first words of the field. */
  words: Words;
  /** Whether the field takes the focus, so a touch opens no keyboard. */
  focus: boolean;
  load: () => void;
  /** Whether the full editor can take the place of this one. */
  isReady: boolean;
  ready: (typed: EarlyText) => void;
  /** Enter ends each of the lines. The description is of the first one. */
  enter: (lines: readonly string[], description: string) => void;
  /** The field goes away with these words. */
  leave?: (text: string, description: string) => void;
  close: (restoreFocus: boolean) => void;
}) {
  const { field, details, text, description, setText, setDescription, typed } =
    useTypedText(words);
  const [isComposing, setComposing] = useState(false);
  // The words of a command in the search come first.
  const [waits, setWaits] = useState(() => !task && isTaskComing(place));

  function add() {
    if (!text.trim()) {
      load();
      return;
    }
    if (!task) {
      setText('');
      setDescription('');
      field.current?.focus();
    }
    enter([text], description);
  }
  const take = useEffectEvent(async (isOpen: () => boolean) => {
    if (!waits) return;
    const held = await takeComingTask(place, !words.title);
    if (!isOpen()) {
      strandText(place, held.text);
      return;
    }
    const lines = (words.title + held.text).split('\n');
    const last = lines.pop() ?? '';
    if (lines.length) enter(lines, description);
    if (held.isLeft) {
      close(false);
      return;
    }
    // The page shows no state between this one and the full editor.
    flushSync(() => {
      setText(last);
      if (lines.length) setDescription('');
      setWaits(false);
    });
    if (held.hadFocus) field.current?.focus();
  });
  const putCaret = useEffectEvent(() => {
    if (focus && mayTakeFocus()) field.current?.focus();
    const { length } = words.title;
    field.current?.setSelectionRange(length, length);
  });
  useLayoutEffect(() => {
    let open = true;
    putCaret();
    void take(() => open);
    return () => {
      open = false;
    };
  }, []);
  const replace = useEffectEvent(() => ready(typed()));
  const canReplace = isReady && !waits && !isComposing;
  useLayoutEffect(() => {
    if (canReplace) replace();
  }, [canReplace]);
  const start = useEffectEvent(load);
  const end = useEffectEvent(() => leave?.(text, description));
  useEffect(() => {
    start();
    return () => end();
  }, []);
  useDoublePress(field);

  return (
    <Card
      as="form"
      id={task ? undefined : 'task-line'}
      aria-label={task ? 'Edit task' : 'New task'}
      {...editorCard(task !== undefined)}
      onCompositionStart={() => setComposing(true)}
      // Safari changes the value after this event.
      onCompositionEnd={() => setTimeout(() => setComposing(false), 0)}
      data-unsaved={
        (task && (text !== words.title || description !== words.description)) ||
        undefined
      }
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
        } else if (
          event.key === 'Enter' &&
          event.target instanceof HTMLTextAreaElement
        ) {
          event.preventDefault();
          if (!event.repeat) add();
        }
      }}
    >
      <Inline
        gap={3}
        padX={task ? undefined : 3}
        padY={task ? undefined : 1}
        className={`min-w-0 md:basis-full ${task ? taskRowEditClassNames.text : ''}`}
      >
        {task && (
          <span className={taskRowEditClassNames.check}>
            <TaskCheck task={task} completed={false} disabled change={add} />
          </span>
        )}
        <Stack gap={{ fine: 3, coarse: 0 }} className="min-w-0 flex-1">
          <EarlyName
            id={task ? 'task-edit-title' : 'task-title'}
            field={field}
            text={text}
            change={setText}
            enter={add}
          />
          <DescriptionField
            field={details}
            value={description}
            change={setDescription}
          />
        </Stack>
      </Inline>
      <EarlyButtons
        task={task}
        canSave={!!text.trim()}
        cancel={() => close(true)}
      />
    </Card>
  );
}
