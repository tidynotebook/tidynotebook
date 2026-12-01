import { Fragment, useLayoutEffect, useRef } from 'react';
import type { TaskPart } from '@notesapp/core';
import { taskTitleMatches } from '../../lib/task-title-matches.ts';
import { dayLabel, repeatLabel } from './task-facts.tsx';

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
  line,
  parts,
  change,
  memberName,
  remove,
}: {
  line: string;
  parts: readonly TaskPart[];
  change: (value: string) => void;
  memberName: (id: string) => string;
  remove: (parts: readonly TaskPart[]) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const matches = taskTitleMatches(line, parts);
  function eraseMatch(input: HTMLTextAreaElement) {
    if (input.selectionStart !== input.selectionEnd) return false;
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
    <div className="relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap wrap-anywhere text-body text-strong"
      >
        {matches.map((match, i) => (
          <Fragment key={match.start}>
            {line.slice(matches[i - 1]?.end ?? 0, match.start)}
            <mark className="box-decoration-clone rounded-sm bg-accent-match text-accent-match-text ring-1 ring-accent-match">
              {line.slice(match.start, match.end)}
            </mark>
          </Fragment>
        ))}
        {line.slice(matches.at(-1)?.end ?? 0)}
      </div>
      <textarea
        ref={field}
        id="task-title"
        autoFocus
        rows={1}
        autoComplete="off"
        enterKeyHint="done"
        aria-label="Task name"
        placeholder="Task name"
        value={line}
        className="relative block w-full resize-none field-sizing-content wrap-anywhere bg-transparent text-body text-transparent caret-strong outline-none placeholder:text-muted"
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
