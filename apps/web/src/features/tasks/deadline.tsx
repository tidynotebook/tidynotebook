import {
  Suspense,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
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
  LoadingState,
  Picker,
  Stack,
  TextField,
  RepeatIcon,
} from '@notesapp/ui';
import { writableRepeat } from './input.ts';
import { localDateOrder, useTaskParser } from './parser.ts';
import { dayLabel, deadlineLabel, repeatLabel } from './task-facts.tsx';
import { SidebarCalendar } from '../daily-notes/calendar-entry.tsx';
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
        <DeadlineForm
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

function DeadlineForm({
  zone,
  due,
  repeat,
  needsTime,
  save,
  picker,
}: Props & {
  save: (value: Deadline) => void;
  picker: {
    id: string;
    anchor: RefObject<HTMLButtonElement | null>;
    close: () => void;
  };
}) {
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
  const [choosingRepeat, setChoosingRepeat] = useState(false);
  const [custom, setCustom] = useState(false);
  const repeatOpener = useRef<HTMLButtonElement>(null);
  const repeatPanel = useRef<HTMLDivElement>(null);
  const previousRepeat = useRef(false);
  useLayoutEffect(() => {
    if (choosingRepeat) {
      (
        repeatPanel.current?.querySelector<HTMLButtonElement>(
          'button[aria-checked="true"]',
        ) ?? repeatPanel.current?.querySelector('button')
      )?.focus();
    } else if (previousRepeat.current) repeatOpener.current?.focus();
    previousRepeat.current = choosingRepeat;
  }, [choosingRepeat]);
  const today = parseCalendarDate(floatingTimeAt(now, zone).date);
  function changeRepeat(next: TaskRepeat | null) {
    commitText();
    if (next && !date) setDate(next.anchor);
    setRule(next);
  }
  const actions = !choosingRepeat && (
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
      {choosingRepeat ? (
        <Stack ref={repeatPanel} gap={2}>
          <h3 className="text-group">Repeat</h3>
          <RepeatFields
            date={date || floatingTimeAt(now, zone).date}
            rule={value.repeat}
            custom={custom}
            setCustom={setCustom}
            change={changeRepeat}
            choose={(next) => {
              changeRepeat(next);
              setChoosingRepeat(false);
            }}
          />
          <Button size="compact" onClick={() => setChoosingRepeat(false)}>
            Back to deadline
          </Button>
        </Stack>
      ) : (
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
            placeholder="Friday at 9am"
            value={line}
            onChange={setLine}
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
                ?.parseTaskInput(day, context)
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
          {today && (
            <Suspense fallback={<LoadingState label="Loading calendar" />}>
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
            </Suspense>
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
        </Stack>
      )}
    </Picker>
  );
}
