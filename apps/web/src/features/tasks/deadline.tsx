import { TaskPicker } from './picker.tsx';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import {
  floatingTimeAt,
  parseCalendarDate,
  formatCalendarDate,
  isRepeatRule,
  isTaskDue,
  type TaskDue,
} from '@notesapp/core';
import type { TaskRepeat } from '@notesapp/api-client';
import {
  Button,
  CalendarIcon,
  Inline,
  ListRow,
  Notice,
  Stack,
  TextField,
  RepeatIcon,
} from '@notesapp/ui';
import { writableRepeat } from './input.ts';
import { localDateOrder, useTaskParser } from './parser.ts';
import { dayLabel, deadlineLabel, repeatLabel } from './task-facts.tsx';
import { SidebarCalendar } from '../daily-notes/calendar.tsx';
import { RepeatFields } from './repeat-fields.tsx';

type Deadline = { due: TaskDue | null; repeat: TaskRepeat | null };
const shortWeekday = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  timeZone: 'UTC',
});
type Props = Deadline & {
  zone: string;
  needsTime?: boolean;
  disabled?: boolean;
  row?: boolean;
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
        className={!props.row && !props.due ? 'text-muted!' : undefined}
        variant="ghost"
        size={props.row ? 'field' : 'property'}
        label={
          'Deadline, ' +
          (props.due
            ? deadlineLabel(props.due, Date.now(), props.zone)
            : 'None')
        }
        icon={<CalendarIcon />}
        ref={anchor}
        ariaControls={id}
        ariaExpanded={open}
        ariaHasPopup="dialog"
        disabled={props.disabled}
        onClick={() => setOpen(!open)}
      >
        {props.due
          ? deadlineLabel(props.due, Date.now(), props.zone)
          : props.row
            ? 'None'
            : 'Deadline'}
      </Button>
      {open && (
        <TaskPicker id={id} label="Deadline" anchor={anchor} onClose={close}>
          <DeadlineForm
            {...props}
            save={(value) => {
              props.change(value);
              close();
            }}
          />
        </TaskPicker>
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
  const [choosingRepeat, setChoosingRepeat] = useState(false);
  const repeatOpener = useRef<HTMLButtonElement>(null);
  const repeatPanel = useRef<HTMLDivElement>(null);
  const previousRepeat = useRef(false);
  useLayoutEffect(() => {
    if (choosingRepeat) {
      (
        repeatPanel.current?.querySelector<HTMLButtonElement>(
          'button[aria-pressed="true"]',
        ) ?? repeatPanel.current?.querySelector('button')
      )?.focus();
    } else if (previousRepeat.current) repeatOpener.current?.focus();
    previousRepeat.current = choosingRepeat;
  }, [choosingRepeat]);
  const today = parseCalendarDate(floatingTimeAt(now, zone).date);
  if (choosingRepeat)
    return (
      <Stack ref={repeatPanel} gap={2} pad={2}>
        <h3 className="text-group">Repeat</h3>
        <RepeatFields
          date={date || floatingTimeAt(now, zone).date}
          rule={value.repeat}
          change={(next) => {
            commitText();
            if (next && !date) setDate(next.anchor);
            setRule(next);
          }}
        />
        <Button size="compact" onClick={() => setChoosingRepeat(false)}>
          Back to deadline
        </Button>
      </Stack>
    );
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
      <Stack gap={0}>
        {['Today', 'Tomorrow', 'Next week'].map((day) => {
          const candidate = parser
            ?.parseTaskInput(day, context)
            .parts.find((part) => part.kind === 'date');
          const quickDate = candidate?.kind === 'date' ? candidate.value : null;
          const hint =
            quickDate === null
              ? undefined
              : day === 'Next week'
                ? dayLabel(quickDate)
                : shortWeekday.format(new Date(quickDate + 'T12:00:00Z'));
          return (
            <ListRow
              key={day}
              density="menu"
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
      {today && (
        <SidebarCalendar
          today={today}
          todayLabel="Choose today"
          openNoteDate={parseCalendarDate(date)}
          daysWithNotes={() => new Set()}
          onOpen={(day) => {
            commitText();
            setDate(formatCalendarDate(day));
          }}
        />
      )}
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
      <Button
        size="compact"
        variant="ghost"
        className="justify-start!"
        ref={repeatOpener}
        icon={<RepeatIcon />}
        onClick={() => setChoosingRepeat(true)}
      >
        {'Repeat, ' + (value.repeat ? repeatLabel(value.repeat) : 'None')}
      </Button>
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
