import { useId, useRef, useState } from 'react';
import {
  floatingTimeAt,
  isRepeatRule,
  isTaskDue,
  type TaskDue,
} from '@notesapp/core';
import type { TaskRepeat } from '@notesapp/api-client';
import {
  Button,
  CalendarIcon,
  FieldPopover,
  Inline,
  Notice,
  Stack,
  TextField,
  fieldClassName,
} from '@notesapp/ui';
import { writableRepeat } from './input.ts';
import { localDateOrder, useTaskParser } from './parser.ts';
import { RepeatFields } from './repeat-fields.tsx';

type Deadline = { due: TaskDue | null; repeat: TaskRepeat | null };
type Props = Deadline & {
  zone: string;
  needsTime?: boolean;
  disabled?: boolean;
  change: (value: Deadline) => void;
};

export function TaskDeadline(props: Props) {
  const id = useId(),
    anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    anchor.current?.focus();
  };
  return (
    <>
      <Button
        variant="secondary"
        icon={<CalendarIcon />}
        ref={anchor}
        ariaControls={id}
        ariaExpanded={open}
        ariaHasPopup="dialog"
        disabled={props.disabled}
        onClick={() => setOpen(!open)}
      >
        {props.due
          ? [props.due.date, props.due.time].filter(Boolean).join(', ')
          : 'Deadline'}
      </Button>
      {open && (
        <FieldPopover id={id} label="Deadline" anchor={anchor} onClose={close}>
          <DeadlineForm
            {...props}
            save={(value) => {
              props.change(value);
              close();
            }}
          />
        </FieldPopover>
      )}
    </>
  );
}

function DeadlineForm({
  zone,
  due,
  repeat,
  needsTime,
  save,
}: Props & { save: (value: Deadline) => void }) {
  const { parser, failed } = useTaskParser(),
    id = useId();
  const [now] = useState(Date.now);
  const [line, setLine] = useState(''),
    [manualDate, setDate] = useState(due?.date ?? ''),
    [manualTime, setTime] = useState(due?.time ?? ''),
    [rule, setRule] = useState<TaskRepeat | null>(repeat);
  const context = {
    instant: now,
    timeZone: zone,
    dateOrder: localDateOrder(now),
    members: [],
    keep: [],
  };
  const parsed = parser?.parseTaskInput(line, context);
  const datePart = parsed?.parts.find((p) => p.kind === 'date'),
    timePart = parsed?.parts.find((p) => p.kind === 'time');
  const relative = parsed?.parts.find((p) => p.kind === 'relativeTime');
  const repeated = parsed?.parts.find((p) => p.kind === 'repeat');
  const time =
    relative?.value.time ??
    (timePart?.kind === 'time' ? timePart.value : manualTime);
  const date =
    relative?.value.date ??
    (datePart?.kind === 'date' ? datePart.value : undefined) ??
    repeated?.value.anchor ??
    (manualDate || (time ? floatingTimeAt(now, zone).date : ''));
  const effectiveRule = repeated ? writableRepeat(repeated.value) : rule;
  const value: Deadline = {
    due: date ? { date, ...(time ? { time } : {}) } : null,
    repeat:
      effectiveRule && date
        ? {
            ...effectiveRule,
            anchor:
              repeat?.anchor && due?.date === date
                ? effectiveRule.anchor
                : date,
          }
        : null,
  };
  const valid =
    (!needsTime || !!time) &&
    (!time || !!date) &&
    (!value.due || isTaskDue(value.due)) &&
    (!value.repeat || isRepeatRule(value.repeat)) &&
    (!line ||
      (!!parsed?.parts.length && !parsed.title && !parsed.issues.length));
  function commitText() {
    setDate(date);
    setTime(time);
    setRule(value.repeat);
    setLine('');
  }
  return (
    <Stack
      gap={2}
      pad={2}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          if (valid) save(value);
        }
      }}
    >
      <TextField
        id={id + '-phrase'}
        label="Deadline"
        placeholder="Friday at 9am"
        value={line}
        onChange={setLine}
      />
      {line && (
        <span aria-live="polite" className="text-secondary text-muted">
          {valid
            ? [date, time].filter(Boolean).join(', ')
            : 'Enter a date, time, or repeat rule.'}
        </span>
      )}
      {failed && (
        <Notice message="Task input could not load. Use the date and time fields." />
      )}
      <Inline gap={1} wrap>
        {['Today', 'Tomorrow', 'Next week'].map((day) => (
          <Button
            key={day}
            size="compact"
            variant="ghost"
            disabled={!parser}
            onClick={() => {
              const candidate = parser
                ?.parseTaskInput(day, context)
                .parts.find((p) => p.kind === 'date');
              if (candidate?.kind === 'date') {
                commitText();
                setDate(candidate.value);
              }
            }}
          >
            {day}
          </Button>
        ))}
      </Inline>
      <label>
        Date
        <input
          type="date"
          className={fieldClassName()}
          value={date}
          onChange={(e) => {
            commitText();
            setDate(e.currentTarget.value);
          }}
        />
      </label>
      <label>
        Time
        <input
          type="time"
          className={fieldClassName()}
          value={time}
          onChange={(e) => {
            commitText();
            setTime(e.currentTarget.value);
          }}
        />
      </label>
      <RepeatFields
        date={date}
        rule={value.repeat}
        change={(next) => {
          commitText();
          setRule(next);
        }}
      />
      {needsTime && !time && (
        <Notice message="Remove the reminders that use the deadline time first." />
      )}
      <Inline gap={2} justify="between">
        <Button
          size="compact"
          variant="ghost"
          disabled={needsTime}
          onClick={() => save({ due: null, repeat: null })}
        >
          Clear
        </Button>
        <Button size="compact" disabled={!valid} onClick={() => save(value)}>
          Done
        </Button>
      </Inline>
    </Stack>
  );
}
