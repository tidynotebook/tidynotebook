import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import {
  inlineTextAreaClassName,
  taskTitleMatchClasses,
} from '@tidynotebook/ui';
import type { Task } from '@tidynotebook/core';
import { isTooLong } from '../../lib/task-limits.ts';
import { isTaskComing, strandText, takeComingTask } from './coming-task.ts';
import type { KeptRowDraft } from './row-draft.ts';
import type { TaskPlace } from './unsaved-tasks.ts';
import { stillControls, type StillOptions } from './still-controls.tsx';
import { TaskForm } from './task-form.tsx';
import { mayTakeFocus } from './task-focus.ts';

/** The place of the caret, for the full editor. */
export type EarlyCaret = {
  /** Whether the person types the description, so the caret is there. */
  readonly inDescription: boolean;
  /** Nothing puts the caret at the end. */
  readonly from: number | undefined;
  readonly to: number | undefined;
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

function useStartAndEnd(load: () => void, leave: () => void): void {
  const start = useEffectEvent(load);
  const end = useEffectEvent(leave);
  useEffect(() => {
    start();
    return () => end();
  }, []);
}

function useReplace(canReplace: boolean, replace: () => void): void {
  const now = useEffectEvent(replace);
  useLayoutEffect(() => {
    if (canReplace) now();
  }, [canReplace]);
}

type Words = { readonly title: string; readonly description: string };

/** The two fields of the small editor. */
function useTypedText(words: Words, draft: KeptRowDraft | null) {
  const field = useRef<HTMLTextAreaElement>(null);
  const details = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(draft?.read().line ?? words.title);
  const [description, setDescription] = useState(
    draft?.read().description ?? words.description,
  );
  const isJoined = useRef(draft !== null);
  useLayoutEffect(() => {
    if (!draft) return;
    if (isJoined.current) {
      draft.type(text, description);
      return;
    }
    isJoined.current = true;
    const joined = draft.join(text, description);
    setText(joined.line);
    setDescription(joined.description);
  }, [draft, text, description]);
  useDoublePress(field);
  return {
    field,
    details,
    text,
    description,
    setText,
    setDescription,
    caret: (): EarlyCaret => {
      const inDescription = document.activeElement === details.current;
      const typed = (inDescription ? details : field).current;
      const { line, description } = draft?.read() ?? {};
      // The draft can have other words than the field.
      const place =
        typed?.value === (inDescription ? description : line) ? typed : null;
      return {
        inDescription,
        from: place?.selectionStart,
        to: place?.selectionEnd,
      };
    },
  };
}

/** The lines that Enter ended, and the text that stays in the field. A line that is too long stays with all after it. */
function splitLines(text: string) {
  const lines = text.split('\n');
  const long = lines.findIndex((line) => isTooLong(line, ''));
  const end = long < 0 ? lines.length - 1 : long;
  return { ended: lines.slice(0, end), rest: lines.slice(end).join(' ') };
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
    <div className="relative">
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

type Props = {
  /** The task of the row, or nothing for a new task. */
  task?: Task;
  options: StillOptions;
  /** What the form of a saved task shows of its row and its side panel. */
  row?: Pick<
    NonNullable<ComponentProps<typeof TaskForm>['edited']>,
    'moreDetails' | 'workspace'
  >;
  place: TaskPlace;
  /** The first words of the fields. */
  words: Words;
  /** Keeps the words on this device, once its code is there. */
  draft: KeptRowDraft | null;
  /** Whether the field takes the focus, so a touch opens no keyboard. */
  focus: boolean;
  load: () => void;
  /** Whether the full editor can take the place of this one. */
  isReady: boolean;
  ready: (caret: EarlyCaret) => void;
  /** Enter ends each of the lines. The description is of the first one. */
  enter: (lines: readonly string[], description: string) => void;
  /** Hears each change of the words. */
  change?: (text: string, description: string) => void;
  /** The field goes away with these words. */
  leave?: (text: string, description: string) => void;
  close: (restoreFocus: boolean) => void;
};

/**
 * The name field of a task while the code of the full editor loads. It is
 * there at once, so the keys of a person have a place, and Enter adds a task.
 */
export function EarlyEditor({
  task,
  options,
  row,
  place,
  words,
  draft,
  focus,
  load,
  isReady,
  ready,
  enter,
  change,
  leave,
  close,
}: Props) {
  const { field, details, text, description, setText, setDescription, caret } =
    useTypedText(words, draft);
  const [isComposing, setComposing] = useState(false);
  // The words of a command in the search come first.
  const [waits, setWaits] = useState(() => !task && isTaskComing(place));

  function add() {
    if (
      !text.trim() ||
      isTooLong(text, description) ||
      // Only the full editor knows the options of an earlier visit.
      (!task && draft?.hasOptions())
    ) {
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
    const held = await takeComingTask(place, !text && !description);
    if (!isOpen()) {
      strandText(place, held.text);
      return;
    }
    // The words of an earlier visit are another task.
    const isApart = draft?.isKept() && (held.isLeft || held.text !== '');
    const { ended, rest } = splitLines((isApart ? '' : text) + held.text);
    // The page shows no state between this one and the full editor.
    flushSync(() => {
      if (isApart) draft?.restart();
      if (ended.length) enter(ended, isApart ? '' : description);
      if (held.isLeft) {
        strandText(place, held.text && rest);
        close(false);
        return;
      }
      setText(rest);
      if (ended.length || isApart) setDescription('');
      setWaits(false);
    });
    if (held.hadFocus && !held.isLeft) field.current?.focus();
  });
  const putCaret = useEffectEvent(() => {
    if (focus && mayTakeFocus()) field.current?.focus();
    const { length } = text;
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
  useReplace(isReady && !!draft && !waits && !isComposing, () =>
    ready(caret()),
  );
  const tell = useEffectEvent(() => change?.(text, description));
  useEffect(() => tell(), [text, description]);
  useStartAndEnd(load, () => leave?.(text, description));

  return (
    <TaskForm
      edited={
        task && {
          ...row,
          task,
          complete: undefined,
          openPanel: () => undefined,
        }
      }
      accountId={options.accountId}
      name={
        <EarlyName
          id={task ? 'task-edit-title' : 'task-title'}
          field={field}
          text={text}
          change={setText}
          enter={add}
        />
      }
      description={{
        field: details,
        value: description,
        change: setDescription,
      }}
      controls={stillControls(options)}
      isStill
      canSave={!!text.trim()}
      close={() => close(true)}
      onCompositionStart={() => setComposing(true)}
      // Safari changes the value after this event.
      onCompositionEnd={() => setTimeout(() => setComposing(false), 0)}
      data-unsaved={
        (task && (text !== task.title || description !== task.description)) ||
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
    />
  );
}
