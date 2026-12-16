import { Fragment, useLayoutEffect, type RefObject } from 'react';
import type { TaskPart } from '@tidynotebook/core';
import {
  inlineTextAreaClassName,
  taskTitleMatchClasses,
  transitionFieldLine,
} from '@tidynotebook/ui';
import { taskTitleMatches } from '../../lib/task-title-matches.ts';
import { repeatLabel } from './task-facts.tsx';
import { dayLabel } from './date-labels.ts';

/**
 * The wrapper of the name or the description field, as classes. A neutral
 * line marks the field that has the caret. It is in the middle of the 12 px
 * between the two texts.
 */
export const taskTextFieldClassName = `relative before:pointer-events-none before:absolute before:inset-x-1/2 before:-bottom-1.5 coarse:before:bottom-1 before:border-b before:border-muted focus-within:before:inset-x-0 focus-within:starting:before:inset-x-1/2 ${transitionFieldLine}`;

function matchValue(part: TaskPart, memberName: (id: string) => string) {
  switch (part.kind) {
    case 'repeat':
      return 'Repeat, ' + repeatLabel(part.value, true);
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

export function TaskTitleField({
  id,
  field,
  line,
  parts,
  change,
  memberName,
  remove,
  readOnly = false,
  autoFocus = true,
}: {
  autoFocus?: boolean;
  readOnly?: boolean;
  id: string;
  field: RefObject<HTMLTextAreaElement | null>;
  line: string;
  parts: readonly TaskPart[];
  change: (value: string) => void;
  memberName: (id: string) => string;
  remove: (parts: readonly TaskPart[]) => void;
}) {
  const matches = taskTitleMatches(line, parts);
  function eraseMatch(input: HTMLTextAreaElement) {
    if (input.readOnly || input.selectionStart !== input.selectionEnd)
      return false;
    const match = matches.find((part) => part.end === input.selectionStart);
    if (!match) return false;
    input.setRangeText('', match.start, match.end, 'start');
    change(input.value);
    remove(match.parts);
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
        eraseMatch(input)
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
            eraseMatch(event.currentTarget)
          )
            event.preventDefault();
        }}
      />
      <div
        aria-live="polite"
        aria-relevant="additions text"
        className="sr-only"
      >
        {matches.map((match) => (
          <span key={match.parts[0]?.kind}>
            {match.parts.map((part) => matchValue(part, memberName)).join(', ')}
            .{' '}
          </span>
        ))}
      </div>
    </div>
  );
}
