import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  addSteps,
  descriptionBlocks,
  setStepDone,
  setStepText,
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
  taskStepMarkClassName,
  taskStepWordsClassName,
} from '@tidynotebook/ui';
import { taskPanelFieldId } from './task-panel-field.ts';

/** Saves a change of the description. Answers false after a failure. */
export type ChangeDescription = (
  change: (description: string) => string,
) => Promise<boolean>;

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
  // The step as it was when the person started to type.
  const [draft, setDraft] = useState<{ from: TaskStep; text: string }>();
  // A second save of one draft could change another step with the same words.
  const saving = useRef<typeof draft>(undefined);
  async function save() {
    if (!draft || saving.current === draft) return;
    saving.current = draft;
    const { from, text } = draft;
    const saved =
      text.trim() === from.text ||
      (await change((description) => setStepText(description, from, text)));
    if (saved) setDraft((current) => (current === draft ? undefined : current));
    else saving.current = undefined;
  }
  const closed = useEffectEvent(() => void save());
  // The panel can close with no blur of the field.
  useEffect(() => () => closed(), []);
  return (
    <textarea
      rows={1}
      aria-label={'Step ' + step.text}
      enterKeyHint="done"
      value={draft?.text ?? step.text}
      className={inlineTextAreaClassName('step')}
      onChange={(event) =>
        setDraft({ from: draft?.from ?? step, text: event.currentTarget.value })
      }
      onBlur={() => void save()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          next();
        } else if (event.key === 'Escape' && draft) {
          event.preventDefault();
          setDraft(undefined);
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
      <span className={taskStepMarkClassName()}>
        <button
          type="button"
          role="checkbox"
          aria-checked={step.done}
          aria-label={step.text || 'Step with no words'}
          disabled={!change}
          className={taskCheckTargetClassName()}
          onClick={() =>
            void change?.((description) =>
              setStepDone(description, step, !step.done),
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
        <span className={taskStepWordsClassName()}>
          <LinkedText text={step.text} />
        </span>
      )}
      {links.map(({ href, text }) => (
        <span key={href} className={taskStepMarkClassName()}>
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
    const saved = await change((description) => addSteps(description, text));
    if (!saved) setText((typed) => typed || text);
  }
  const closed = useEffectEvent(() => void add());
  useEffect(() => () => closed(), []);
  return (
    <Inline gap={3} align="start" className="text-muted">
      <span className={taskStepMarkClassName()}>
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
  return (
    <Stack gap={2} id={taskPanelFieldId('steps', task)}>
      {descriptionBlocks(task.description).map((block, index) =>
        block.kind === 'text' ? (
          <p
            key={index}
            className="min-w-0 whitespace-pre-wrap wrap-anywhere text-secondary text-muted"
          >
            <LinkedText text={block.text} />
          </p>
        ) : (
          <Stack
            key={index}
            role="list"
            aria-label="Steps"
            gap={{ fine: 1, coarse: 0 }}
          >
            {block.steps.map((step) => (
              <Step
                key={step.line}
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
