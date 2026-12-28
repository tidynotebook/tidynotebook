import { useId, useRef, useState, type RefObject } from 'react';
import {
  floatingTimeAt,
  isRepeatRule,
  isTaskDue,
  type Task,
  type TaskDue,
} from '@tidynotebook/core';
import type { TaskRepeat } from '@tidynotebook/api-client';
import {
  Button,
  CalendarIcon,
  Inline,
  ListRow,
  Notice,
  Picker,
  Stack,
  taskControlClassName,
  taskControlWordsClassName,
  taskDetailIconClassName,
  TextField,
  usePhonePicker,
} from '@tidynotebook/ui';
import { writableRepeat } from './input.ts';
import { useTaskParser } from './parser.ts';
import { dayLabel, deadlineLabel, openDeadline } from './date-labels.ts';
import { useWordsClock } from './use-words-clock.ts';
import { TaskCalendar } from './task-calendar.tsx';

type Deadline = { due: TaskDue | null; repeat: TaskRepeat | null };
const shortWeekday = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  timeZone: 'UTC',
});
type Props = Deadline & {
  zone: string;
  displayZone: string;
  now: number;
  /** The reminders of the task, because most kinds need a time. */
  reminders?: Task['reminders'] | undefined;
  disabled?: boolean;
  row?: boolean;
  overdueGroup?: boolean | undefined;
  change: (value: Deadline) => void;
};

export function TaskDeadline(props: Props) {
  const id = useId(),
    anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const deadline = props.due && openDeadline(props.due, props);
  const shown =
    props.row && props.due
      ? deadlineLabel(props.due, props.now, props.zone, props.displayZone, true)
      : deadline?.words;
  const close = () => {
    setOpen(false);
    anchor.current?.focus();
  };
  return (
    <>
      <Button
        className={
          props.row
            ? undefined
            : `${taskControlClassName} ${deadline?.tone ?? 'text-muted!'}`
        }
        variant="ghost"
        size={props.row ? 'field' : 'property'}
        label={'Deadline, ' + (shown ?? 'None')}
        icon={
          <CalendarIcon
            className={props.row ? undefined : taskDetailIconClassName}
          />
        }
        ref={anchor}
        ariaControls={id}
        ariaExpanded={open}
        ariaHasPopup="dialog"
        disabled={props.disabled}
        onClick={() => setOpen(!open)}
      >
        {props.row ? (
          (shown ?? 'None')
        ) : (
          <span className={taskControlWordsClassName}>
            {shown ?? 'Deadline'}
          </span>
        )}
      </Button>
      {open && (
        <DeadlineForm
          needsTime={
            props.reminders?.some((r) => r.kind !== 'absolute') ?? false
          }
          {...props}
          picker={{ id, anchor, close }}
          save={(value) => {
            props.change(value);
            close();
          }}
        />
      )}
    </>
  );
}

type FormProps = Props & {
  needsTime: boolean;
  save: (value: Deadline) => void;
  picker: {
    id: string;
    anchor: RefObject<HTMLButtonElement | null>;
    close: () => void;
  };
};

function DeadlineForm({
  zone,
  due,
  repeat,
  needsTime,
  save,
  picker,
}: FormProps) {
  const { parser, failed } = useTaskParser(),
    id = useId();
  const phone = usePhonePicker();
  const words = useWordsClock();
  const [line, setLine] = useState(''),
    [manualDate, setDate] = useState(due?.date ?? ''),
    [manualTime, setTime] = useState(due?.time ?? ''),
    [rule, setRule] = useState<TaskRepeat | null>(repeat);
  const context = { ...words.reading(zone), members: [] };
  const parsed = parser?.parseTaskInput(line, context);
  words.follow(zone, parsed);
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
    (manualDate || (time ? floatingTimeAt(words.now, zone).date : ''));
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
  const validPhrase =
    !line || (!!parsed?.parts.length && !parsed.title && !parsed.issues.length);
  const valid =
    (!needsTime || !!time) &&
    (!time || !!date) &&
    (!value.due || isTaskDue(value.due)) &&
    (!value.repeat || isRepeatRule(value.repeat)) &&
    validPhrase;
  function commitText() {
    setDate(date);
    setTime(time);
    setRule(value.repeat);
    setLine('');
  }
  const actions = (
    <>
      <Button
        variant="ghost"
        disabled={needsTime}
        onClick={() => save({ due: null, repeat: null })}
      >
        Clear
      </Button>
      <Button disabled={!valid} onClick={() => save(value)}>
        Done
      </Button>
    </>
  );
  return (
    <Picker
      id={picker.id}
      label="Deadline"
      anchor={picker.anchor}
      onClose={picker.close}
      actions={actions}
      preserveSecondary
    >
      <Stack
        gap={2}
        onKeyDown={(event) => {
          if (
            event.key === 'Enter' &&
            event.target instanceof HTMLInputElement
          ) {
            event.preventDefault();
            if (valid) save(value);
          }
        }}
      >
        <TextField
          id={id + '-phrase'}
          label="Deadline"
          hideLabel={phone}
          placeholder="Friday at 9am"
          value={line}
          onChange={words.typing(setLine)}
          error={
            parser && !validPhrase
              ? 'Enter a date, time, or repeat rule.'
              : undefined
          }
        />
        {failed && (
          <Notice message="Task input could not load. Use the date and time fields." />
        )}
        <Stack as="section" aria-label="Quick dates" gap={0}>
          {['Today', 'Tomorrow', 'Next week'].map((day) => {
            const candidate = parser
              ?.parseTaskInput(day, { ...context, instant: words.now })
              .parts.find((part) => part.kind === 'date');
            const quickDate =
              candidate?.kind === 'date' ? candidate.value : null;
            const hint =
              quickDate === null
                ? undefined
                : day === 'Next week'
                  ? dayLabel(quickDate)
                  : shortWeekday.format(new Date(quickDate + 'T12:00:00Z'));
            return (
              <ListRow
                key={day}
                as="button"
                density="menu"
                contentEdge
                label={<span>{day}</span>}
                value={hint}
                disabled={!quickDate}
                onClick={() => {
                  if (!quickDate) return;
                  commitText();
                  setDate(quickDate);
                }}
              />
            );
          })}
        </Stack>
        <TaskCalendar
          now={words.now}
          zone={zone}
          date={date}
          change={(next) => {
            commitText();
            setDate(next);
          }}
        />
        <Inline gap={2} align="end">
          <div className="min-w-0 flex-1">
            <TextField
              id={id + '-time'}
              label="Time"
              placeholder="HH:MM"
              value={time}
              onChange={(next) => {
                commitText();
                setTime(next);
              }}
            />
          </div>
          <Button
            variant="ghost"
            disabled={!time}
            onClick={() => {
              commitText();
              setTime('');
            }}
          >
            No time
          </Button>
        </Inline>
        {needsTime && !time && (
          <Notice message="Remove the reminders that use the deadline time first." />
        )}
      </Stack>
    </Picker>
  );
}
