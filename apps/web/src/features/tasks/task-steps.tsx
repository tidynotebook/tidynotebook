import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  addSteps,
  descriptionBlocks,
  setStepDone,
  setStepText,
  stepKeys,
  stepWords,
  taskSteps,
  type StepChange,
  type StepKey,
  type TaskStep,
} from '../../lib/task-steps.ts';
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
import { taskPanelFieldId } from './task-panel-field.ts';

/**
 * Saves a change of the description. The change answers null when it does not
 * find its step, and the page then shows `missing`. A failure answers null.
 */
export type ChangeDescription = (
  change: (description: string) => StepChange | null,
  missing: string,
) => Promise<StepChange | null>;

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
  step,
  change,
  next,
}: {
  step: TaskStep;
  change: ChangeDescription;
  next: () => void;
}) {
  const [typed, setTyped] = useState<string>();
  /** The step that the typed words replace. */
  const from = useRef<TaskStep>(undefined);
  /** Whether the last save failed, and the person saw why. */
  const refused = useRef(false);
  const added = useRef('');
  const lastSave = useRef(Promise.resolve());
  async function write(words: string) {
    const start = from.current;
    if (!start && added.current !== words) {
      // The step went away with its last save, and these words came after it.
      added.current = words;
      await change((description) => addSteps(description, words), '');
    }
    if (start && stepWords(words) !== start.text) {
      const saved = await change(
        (description) => setStepText(description, start, words),
        `The step "${start.text}" changed or is gone. These words were not saved: "${words}"`,
      );
      refused.current = !saved;
      if (!saved) return;
      from.current = saved.step;
    }
    setTyped((now) => (now === words ? undefined : now));
  }
  /** Saves the words after the save that runs, which can change their step. */
  function save(words = typed) {
    if (words === undefined) return;
    lastSave.current = lastSave.current.then(() => write(words));
  }
  function saveAgain() {
    // The person saw that the step changed, and saves the words over it.
    if (refused.current) from.current = step;
    save();
  }
  const closed = useEffectEvent(() => save());
  // The panel can close with no blur of the field.
  useEffect(() => () => closed(), []);
  return (
    <textarea
      rows={1}
      aria-label={'Step ' + step.text}
      enterKeyHint="done"
      value={typed ?? step.text}
      className={inlineTextAreaClassName('step')}
      onChange={(event) => {
        if (typed === undefined) {
          from.current = step;
          refused.current = false;
        }
        setTyped(event.currentTarget.value);
      }}
      onBlur={saveAgain}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          next();
        } else if (event.key === 'Escape' && typed !== undefined) {
          event.preventDefault();
          setTyped(undefined);
        }
      }}
    />
  );
}

function Step({
  step,
  change,
  next,
}: {
  step: TaskStep;
  change: ChangeDescription | undefined;
  next: () => void;
}) {
  const links = change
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
          disabled={!change}
          className={taskCheckTargetClassName()}
          onClick={() =>
            void change?.(
              (description) => setStepDone(description, step, !step.done),
              `The step "${step.text}" changed or is gone, so nothing was saved.`,
            )
          }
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
      {change ? (
        <StepWords step={step} change={change} next={next} />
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
  change,
  field,
}: {
  change: ChangeDescription;
  field: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const [text, setText] = useState('');
  async function add() {
    if (!text.trim()) return;
    setText('');
    const saved = await change(
      (description) => addSteps(description, text),
      '',
    );
    if (!saved) setText((typed) => typed || text);
  }
  const closed = useEffectEvent(() => void add());
  useEffect(() => () => closed(), []);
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

function keyed(description: string, known: readonly StepKey[]) {
  const steps = taskSteps(description);
  const keys = stepKeys(known, steps);
  return {
    description,
    keys,
    byLine: new Map(steps.map(({ line }, index) => [line, keys[index]?.key])),
  };
}

/** The words of a description and its steps, which the person can check off. */
export function TaskDescription({
  task,
  change,
}: {
  task: Pick<Task, 'id' | 'description'>;
  /** Saves a change of the steps, or `undefined` for a reader. */
  change: ChangeDescription | undefined;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const { description } = task;
  const [shown, setShown] = useState(() => keyed(description, []));
  let current = shown;
  if (shown.description !== description) {
    current = keyed(description, shown.keys);
    setShown(current);
  }
  const keyOf = (step: TaskStep | undefined) =>
    step && current.byLine.get(step.line);
  return (
    <Stack gap={2} id={taskPanelFieldId('steps', task)}>
      {descriptionBlocks(description).map((block, index) =>
        block.kind === 'text' ? (
          <p
            key={index}
            className="min-w-0 whitespace-pre-wrap wrap-anywhere text-secondary text-muted"
          >
            <LinkedText text={block.text} />
          </p>
        ) : (
          <Stack
            key={`steps ${keyOf(block.steps[0])}`}
            role="list"
            aria-label="Steps"
            gap={{ fine: 1, coarse: 0 }}
          >
            {block.steps.map((step) => (
              <Step
                key={keyOf(step)}
                step={step}
                change={change}
                next={() => field.current?.focus()}
              />
            ))}
          </Stack>
        ),
      )}
      {change && <AddStep change={change} field={field} />}
    </Stack>
  );
}
