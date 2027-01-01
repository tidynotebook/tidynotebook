import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { flushSync } from 'react-dom';
import type { Task } from '@tidynotebook/core';
import { linkedTextParts } from '@tidynotebook/markdown';
import {
  CheckIcon,
  Inline,
  LinkIcon,
  PlusIcon,
  Stack,
  focusOutline,
  inlineTextAreaClassName,
  taskBoxClassName,
  taskCheckTargetClassName,
  taskMarkClassName,
  taskStepClassNames,
} from '@tidynotebook/ui';
import { onPageHidden } from '../../lib/page-hidden.ts';
import { findClosedTabs } from '../../lib/task-words.ts';
import { createStepWords, type StepWordsKept } from './kept-steps.ts';
import { savesOnLeave } from '../../pwa/input-hold.ts';
import {
  createStepList,
  type ChangeDescription,
  type StepList,
  type StepRow,
} from './step-list.ts';
import { taskPanelFieldId } from './task-panel-field.ts';
import { useKeptWords } from './use-kept-draft.ts';

const linkProps = (href: string, name: string) => {
  const page = /^https?:/i.test(href);
  return {
    href,
    target: page ? '_blank' : undefined,
    rel: 'noopener noreferrer',
    'aria-label': page ? name + ', opens in a new tab' : undefined,
  };
};

/** Plain text with its web and mail addresses as links. */
function LinkedText({ text }: { text: string }) {
  return linkedTextParts(text).map((part, index) =>
    part.href === null ? (
      part.text
    ) : (
      <a
        key={index}
        {...linkProps(part.href, part.text)}
        className={`rounded-sm text-accent underline ${focusOutline}`}
      >
        {part.text}
      </a>
    ),
  );
}

/** The words of a step. Enter and a press outside save them, Escape does not. */
function StepWords({
  step: { id, text, typed },
  list,
  next,
}: {
  step: StepRow;
  list: StepList;
  next: () => void;
}) {
  return (
    <textarea
      {...savesOnLeave}
      rows={1}
      aria-label={'Step ' + text}
      enterKeyHint="done"
      value={typed ?? text}
      className={inlineTextAreaClassName('step')}
      onChange={(event) => list.type(id, event.currentTarget.value)}
      onBlur={() => void list.leave(id)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          next();
        } else if (event.key === 'Escape' && list.cancel(id)) {
          event.preventDefault();
        }
      }}
    />
  );
}

function Step({
  step,
  list,
  editable,
  next,
}: {
  step: StepRow;
  list: StepList;
  editable: boolean;
  next: () => void;
}) {
  const { id } = step;
  // The panel can close, or the step can go away, with no blur of the field.
  useEffect(() => () => void list.leave(id), [list, id]);
  const links = editable
    ? linkedTextParts(step.text).flatMap(({ href, text }) =>
        href === null ? [] : [{ href, text }],
      )
    : [];
  return (
    <Inline role="listitem" gap={3} align="start">
      <span className={taskStepClassNames.mark}>
        <button
          type="button"
          role="checkbox"
          aria-checked={step.done}
          aria-label={step.text || 'Step with no words'}
          disabled={!editable}
          className={taskCheckTargetClassName()}
          onClick={() => void list.press(id)}
        >
          <span
            className={
              'inline-flex items-center justify-center ' +
              taskBoxClassName(step.done)
            }
          >
            <CheckIcon
              className={
                step.done
                  ? undefined
                  : 'stroke-transparent forced-colors:forced-color-adjust-none'
              }
            />
          </span>
        </button>
      </span>
      {editable ? (
        <StepWords step={step} list={list} next={next} />
      ) : (
        <span className={taskStepClassNames.words}>
          <LinkedText text={step.text} />
        </span>
      )}
      {links.map(({ href, text }) => (
        <span key={href} className={taskStepClassNames.mark}>
          <a
            {...linkProps(href, text)}
            aria-label={`Open ${text}`}
            className={taskMarkClassName()}
          >
            <LinkIcon className="size-icon-property shrink-0" />
          </a>
        </span>
      ))}
    </Inline>
  );
}

/** The line that adds steps. A pasted list gives one step for each line. */
function AddStep({
  workspaceId,
  list,
  kept,
  field,
}: {
  workspaceId: string;
  list: StepList;
  kept: StepWordsKept;
  field: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const [text, setText] = useState('');
  async function add() {
    if (!text.trim()) return;
    setText('');
    if (!(await list.add(text))) setText((typed) => typed || text);
  }
  const isKept = useRef(false);
  const closed = useEffectEvent(() => {
    if (!isKept.current) void add();
  });
  useEffect(() => () => closed(), []);
  useEffect(() => list.typeNew(text), [list, text]);
  const hidden = useEffectEvent(() => {
    list.leaveAll();
    if (!text.trim()) return;
    void add();
    // The page can hide and close in one task. The next call sees no text.
    flushSync(() => setText(''));
  });
  useEffect(() => onPageHidden(() => hidden()), []);
  // A page that ended can leave words that it did not save.
  useEffect(() => {
    let live = true;
    void findClosedTabs().then(async () => {
      const typed = live && kept.find();
      if (!typed) return;
      const failed = await list.restore(typed);
      if (failed) setText((now) => now || failed);
    });
    return () => {
      live = false;
    };
  }, [list, kept]);
  useKeptWords(workspaceId, async () => {
    isKept.current = true;
    setText('');
    if (await list.keep(text)) return;
    setText((typed) => typed || text);
    throw new Error('The words of the steps are not in the queue.');
  });
  return (
    <Inline gap={3} align="start" className="text-muted">
      <span className={taskStepClassNames.mark}>
        <PlusIcon className="size-icon-property shrink-0" />
      </span>
      <textarea
        ref={field}
        rows={1}
        aria-label="Add a step"
        placeholder="Add a step"
        enterKeyHint="enter"
        value={text}
        className={inlineTextAreaClassName('step')}
        onChange={(event) => setText(event.currentTarget.value)}
        onBlur={() => void add()}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            void add();
          } else if (event.key === 'Escape' && text) {
            event.preventDefault();
            setText('');
          }
        }}
      />
    </Inline>
  );
}

/** The longest time from the end of a touch to its click, in milliseconds. */
const clickDelay = 300;

/**
 * Keeps the rows in their places from the press of a pointer to its click. The
 * press can end a field, and the save of that field must not move a row away
 * from the pointer.
 */
function holdRows(list: StepList) {
  const ended = new AbortController();
  const release = (delay: number) => {
    setTimeout(() => {
      if (ended.signal.aborted) return;
      ended.abort();
      list.release();
    }, delay);
  };
  const on = (
    types: readonly (keyof WindowEventMap)[],
    end: (event: Event) => void,
  ) => {
    for (const type of types)
      window.addEventListener(type, end, {
        capture: true,
        signal: ended.signal,
      });
  };
  list.hold();
  on(['pointerup'], () => release(clickDelay));
  on(['click', 'pointercancel', 'contextmenu', 'dragend'], () => release(0));
  // The window can miss the end of a press outside it.
  on(['blur'], ({ target }) => target === window && release(0));
  on(
    ['pointermove'],
    (event) =>
      event instanceof PointerEvent && event.buttons === 0 && release(0),
  );
}

/** The words of a description and its steps, which the person can check off. */
export function TaskDescription({
  accountId,
  task,
  change,
}: {
  accountId: string;
  task: Pick<Task, 'id' | 'workspaceId' | 'description'>;
  /** Saves a change of the steps, or `undefined` for a reader. */
  change: ChangeDescription | undefined;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const { description } = task;
  const [{ kept, list }] = useState(() => {
    const kept = createStepWords(accountId, task);
    return { kept, list: createStepList(description, kept.write) };
  });
  const blocks = useSyncExternalStore(list.subscribe, list.view);
  useLayoutEffect(() => {
    list.update(description, change);
  }, [list, description, change]);
  return (
    <Stack
      gap={2}
      id={taskPanelFieldId('steps', task)}
      onPointerDownCapture={() => holdRows(list)}
    >
      {blocks.map((block) =>
        block.kind === 'text' ? (
          <p
            key={block.key}
            className="min-w-0 whitespace-pre-wrap wrap-anywhere text-secondary text-muted"
          >
            <LinkedText text={block.text} />
          </p>
        ) : (
          <Stack
            key={block.key}
            role="list"
            aria-label="Steps"
            gap={{ fine: 1, coarse: 0 }}
          >
            {block.steps.map((step) => (
              <Step
                key={step.id}
                step={step}
                list={list}
                editable={!!change}
                next={() => field.current?.focus()}
              />
            ))}
          </Stack>
        ),
      )}
      {change && (
        <AddStep
          workspaceId={task.workspaceId}
          list={list}
          kept={kept}
          field={field}
        />
      )}
    </Stack>
  );
}
