import { Fragment, useLayoutEffect, type RefObject } from 'react';
import type { InputRange, TaskPart } from '@tidynotebook/core';
import {
  inlineTextAreaClassName,
  taskTitleMatchClasses,
} from '@tidynotebook/ui';
import { taskTitleMatches } from '../../lib/task-title-matches.ts';
import { repeatLabel } from './repeat-label.ts';
import { dayLabel } from './date-labels.ts';
import { taskTextFieldClassName } from './title-field-classes.ts';

function matchValue(part: TaskPart, memberName: (id: string) => string) {
  switch (part.kind) {
    case 'repeat': {
      const { until } = part.value;
      const end = until ? ' until ' + dayLabel(until) : '';
      return 'Repeat, ' + repeatLabel(part.value, true) + end;
    }
    case 'date':
      return 'Deadline, ' + dayLabel(part.value);
    case 'time':
      return 'Time, ' + part.value;
    case 'relativeTime':
      return 'Deadline, ' + dayLabel(part.value.date) + ', ' + part.value.time;
    case 'priority':
      return 'Priority, P' + part.value;
    case 'assignee':
      return 'Assignee, ' + memberName(part.value);
  }
}

/** What a screen reader says about each match. Two matches can say the same. */
export function matchWords(
  matches: ReturnType<typeof taskTitleMatches>,
  memberName: (id: string) => string,
) {
  const said = new Set<string>();
  return matches.flatMap(({ parts }) => {
    const words = parts
      .map((part) => matchValue(part, memberName))
      .filter((value) => !said.has(value) && said.add(value));
    const kind = parts[0]?.kind;
    return kind && words.length ? [{ kind, words: words.join(', ') }] : [];
  });
}

export function TaskTitleField({
  id,
  field,
  line,
  parts,
  change,
  memberName,
  keepAsText,
  readOnly = false,
  autoFocus = true,
}: {
  autoFocus?: boolean | undefined;
  readOnly?: boolean;
  id: string;
  field: RefObject<HTMLTextAreaElement | null>;
  line: string;
  parts: readonly TaskPart[];
  change: (value: string) => void;
  memberName: (id: string) => string;
  /** Takes a match back, so its words stay in the name of the task. */
  keepAsText: (range: InputRange, parts: readonly TaskPart[]) => void;
}) {
  const matches = taskTitleMatches(line, parts);
  function releaseMatch(input: HTMLTextAreaElement) {
    if (input.readOnly || input.selectionStart !== input.selectionEnd)
      return false;
    const match = matches.find((part) => part.end === input.selectionStart);
    if (!match) return false;
    keepAsText(match, match.parts);
    return true;
  }
  useLayoutEffect(() => {
    // Phone keyboards can send a deletion without a Backspace key event.
    const input = field.current;
    if (!input) return;
    function beforeInput(event: InputEvent) {
      if (
        event.inputType === 'deleteContentBackward' &&
        !event.isComposing &&
        event.cancelable &&
        input &&
        releaseMatch(input)
      )
        event.preventDefault();
    }
    input.addEventListener('beforeinput', beforeInput);
    return () => input.removeEventListener('beforeinput', beforeInput);
  });
  return (
    <div className={taskTextFieldClassName}>
      <div
        aria-hidden="true"
        data-task-title-mirror=""
        className={taskTitleMatchClasses.mirror}
      >
        {matches.map((match, i) => (
          <Fragment key={match.start}>
            {line.slice(matches[i - 1]?.end ?? 0, match.start)}
            <mark className={taskTitleMatchClasses.match}>
              {line.slice(match.start, match.end)}
            </mark>
          </Fragment>
        ))}
        {line.slice(matches.at(-1)?.end ?? 0)}
      </div>
      <textarea
        ref={field}
        id={id}
        autoFocus={autoFocus}
        readOnly={readOnly}
        rows={1}
        autoComplete="off"
        enterKeyHint="done"
        aria-label="Task name"
        aria-required="true"
        placeholder="Task name"
        value={line}
        className={inlineTextAreaClassName('title')}
        onChange={(event) =>
          change(event.currentTarget.value.replace(/[\r\n]+/g, ' '))
        }
        onKeyDown={(event) => {
          if (
            event.key === 'Backspace' &&
            !event.nativeEvent.isComposing &&
            !event.ctrlKey &&
            !event.altKey &&
            !event.metaKey &&
            releaseMatch(event.currentTarget)
          )
            event.preventDefault();
        }}
      />
      <div
        aria-live="polite"
        aria-relevant="additions text"
        className="sr-only"
      >
        {matchWords(matches, memberName).map(({ kind, words }, i, all) => (
          <span
            key={
              kind +
              (all.findIndex((one) => one.kind === kind) < i ? '-more' : '')
            }
          >
            {words}.{' '}
          </span>
        ))}
      </div>
    </div>
  );
}
