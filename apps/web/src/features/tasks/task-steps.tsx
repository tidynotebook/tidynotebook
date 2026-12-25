import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { addSteps, type TaskStep } from '../../lib/task-steps.ts';
import { keyedDescription } from '../../lib/task-step-keys.ts';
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
import {
  createStepField,
  type ChangeDescription,
  type StepField,
} from './step-field.ts';
import { taskPanelFieldId } from './task-panel-field.ts';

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
  text,
  typed,
  field,
  next,
}: {
  text: string;
  typed: string | undefined;
  field: StepField;
  next: () => void;
}) {
  return (
    <textarea
      rows={1}
      aria-label={'Step ' + text}
      enterKeyHint="done"
      value={typed ?? text}
      className={inlineTextAreaClassName('step')}
      onChange={(event) => field.type(event.currentTarget.value)}
      onBlur={() => void field.leave()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          next();
        } else if (event.key === 'Escape' && field.cancel()) {
          event.preventDefault();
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
  const [typed, setTyped] = useState<string>();
  const [field] = useState(() => createStepField(step, setTyped));
  useLayoutEffect(() => {
    field.update(step, change);
  }, [field, step, change]);
  // The panel can close with no blur of the field.
  useEffect(() => () => void field.leave(), [field]);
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
          onClick={() => void field.press()}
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
        <StepWords text={step.text} typed={typed} field={field} next={next} />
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
      text,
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
  const [shown, setShown] = useState(() => keyedDescription(description));
  let current = shown;
  if (shown.description !== description) {
    current = keyedDescription(description, shown.keys);
    setShown(current);
  }
  return (
    <Stack gap={2} id={taskPanelFieldId('steps', task)}>
      {current.blocks.map((block) =>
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
            {block.steps.map(({ key, step }) => (
              <Step
                key={key}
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
