import { useId, useRef, useState, type RefObject } from 'react';
import {
  floatingTimeAt,
  generateUUID,
  reminderInstant,
  type AutomaticReminderMinutes,
  type Task,
} from '@tidynotebook/core';
import type {
  UpdateTaskInput,
  TaskReminder,
  TaskDue,
} from '@tidynotebook/api-client';
import {
  BellIcon,
  Button,
  ChoiceRow,
  CloseIcon,
  FieldValue,
  Grid,
  Inline,
  PlusIcon,
  Picker,
  Segment,
  SegmentedControl,
  Stack,
  TextField,
  SelectField,
} from '@tidynotebook/ui';
import { dayLabel } from './date-labels.ts';
import { moveTaskChoiceFocus } from './task-choice-focus.ts';
import { TaskFieldRow } from './task-choices.tsx';
import { TaskCalendar } from './task-calendar.tsx';
import { laterTimes, remindersToRepeat } from './remind-again.ts';
import { absoluteReminderTime, timeBeforeDeadline } from './reminder-time.ts';

/** Answers whether the change was saved. */
type Write = (command: UpdateTaskInput['command']) => Promise<boolean>;

function offsetLabel(minutes: number) {
  if (minutes === 0) return 'At the deadline';
  const unit =
    minutes % 1440 === 0 ? 'day' : minutes % 60 === 0 ? 'hour' : 'minute';
  const count = minutes / (unit === 'day' ? 1440 : unit === 'hour' ? 60 : 1);
  return count + ' ' + unit + (count === 1 ? '' : 's') + ' before';
}

function reminderLabel(
  reminder: TaskReminder,
  due: TaskDue | null,
  when?: string | null,
) {
  if (reminder.kind === 'absolute')
    return reminder.date === due?.date
      ? reminder.time
      : dayLabel(reminder.date) + ', ' + reminder.time;
  if (reminder.kind === 'automatic')
    return when ? when + ', automatic' : 'Automatic';
  const offset = offsetLabel(reminder.minutes);
  return when ? when + ', ' + offset : offset;
}

type ReminderFields = {
  due: TaskDue | null;
  zone: string;
  occurrenceId: string;
  save: (value: TaskReminder) => Promise<unknown>;
};

function ReminderButton({ due, zone, occurrenceId, save }: ReminderFields) {
  const id = useId(),
    anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  function close() {
    setOpen(false);
    anchor.current?.focus();
  }
  return (
    <>
      <Button
        ref={anchor}
        variant="ghost"
        size="field"
        icon={<PlusIcon />}
        ariaControls={id}
        ariaExpanded={open}
        ariaHasPopup="dialog"
        onClick={() => setOpen(!open)}
      >
        Add reminder
      </Button>
      {open && (
        <AddReminder
          id={id}
          anchor={anchor}
          due={due}
          zone={zone}
          occurrenceId={occurrenceId}
          save={save}
          close={close}
        />
      )}
    </>
  );
}

function AddReminder({
  due,
  zone,
  occurrenceId,
  save,
  close,
  id,
  anchor,
}: ReminderFields & {
  close: () => void;
  id: string;
  anchor: RefObject<HTMLButtonElement | null>;
}) {
  const [kind, setKind] = useState(due?.time ? 'relative' : 'absolute');
  const [offset, setOffset] = useState('60');
  const [custom, setCustom] = useState('');
  const [date, setDate] = useState(due?.date ?? '');
  const [now] = useState(Date.now);
  const [time, setTime] = useState(due?.time ?? '09:00');
  const [busy, setBusy] = useState(false);
  const [unit, setUnit] = useState('minutes');
  const minutes =
    offset === 'custom'
      ? custom && String(Number(custom) * (unit === 'hours' ? 60 : 1))
      : offset;
  const relativeValid =
    !!due?.time &&
    minutes !== '' &&
    Number.isInteger(Number(minutes)) &&
    Number(minutes) >= 0 &&
    Number(minutes) <= 40320;
  const absolute = absoluteReminderTime(
    date || floatingTimeAt(now, zone).date,
    time,
  );
  const fields =
    kind === 'relative'
      ? relativeValid
        ? { kind: 'relative' as const, minutes: Number(minutes) }
        : undefined
      : date && absolute
        ? {
            kind: 'absolute' as const,
            ...absolute,
            occurrenceId,
            spent: false,
          }
        : undefined;
  function firesAt(before: number) {
    const at = due ? timeBeforeDeadline(due, before, zone) : null;
    if (!at) return null;
    const time = 'offset' in at ? at.time + ' ' + at.offset : at.time;
    return at.date === due?.date ? time : dayLabel(at.date) + ', ' + time;
  }
  async function add() {
    if (!fields || busy) return;
    setBusy(true);
    try {
      await save({ ...fields, id: generateUUID() });
      close();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Picker
      id={id}
      label="Add reminder"
      anchor={anchor}
      onClose={close}
      actions={
        <>
          <Button variant="secondary" size="compact" onClick={close}>
            Cancel
          </Button>
          <Button
            size="compact"
            disabled={!fields || busy}
            onClick={() => void add()}
          >
            Add reminder
          </Button>
        </>
      }
    >
      <Stack gap={2}>
        <SegmentedControl label="Reminder time">
          <Segment
            disabled={!due?.time}
            pressed={kind === 'relative'}
            onClick={() => setKind('relative')}
          >
            Before deadline
          </Segment>
          <Segment
            pressed={kind === 'absolute'}
            onClick={() => setKind('absolute')}
          >
            At a time
          </Segment>
        </SegmentedControl>
        {kind === 'relative' ? (
          <>
            <Stack
              gap={0}
              role="menu"
              aria-label="Time before the deadline"
              onKeyDown={(event) =>
                moveTaskChoiceFocus(event, event.currentTarget)
              }
            >
              {[
                ...[0, 10, 60, 1440].map((value) => ({
                  id: String(value),
                  label: offsetLabel(value),
                  hint: firesAt(value),
                })),
                {
                  id: 'custom',
                  label: 'Custom',
                  hint:
                    offset === 'custom' && relativeValid
                      ? firesAt(Number(minutes))
                      : null,
                },
              ].map(({ id: value, label, hint }) => (
                <ChoiceRow
                  key={value}
                  item={{
                    id: value,
                    label,
                    hint: hint ?? undefined,
                    selected: offset === value,
                    onSelect: () => setOffset(value),
                  }}
                />
              ))}
            </Stack>
            {offset === 'custom' && (
              <Grid gap={2} className="grid-cols-2">
                <TextField
                  id={id + '-minutes'}
                  label="Amount before"
                  inputType="number"
                  value={custom}
                  onChange={setCustom}
                />
                <SelectField
                  id={id + '-unit'}
                  label="Unit"
                  value={unit}
                  onChange={setUnit}
                  options={[
                    { value: 'minutes', label: 'Minutes' },
                    { value: 'hours', label: 'Hours' },
                  ]}
                />
              </Grid>
            )}
          </>
        ) : (
          <Stack gap={2}>
            <Inline gap={2} justify="between" className="text-body">
              <span className="text-label">Date</span>
              <span aria-live="polite">
                {date ? dayLabel(date) : 'Choose a date'}
              </span>
            </Inline>
            <TaskCalendar now={now} zone={zone} date={date} change={setDate} />
            <TextField
              id={id + '-time'}
              label="Time"
              placeholder="HH:MM"
              value={time}
              error={
                time.trim() && !absolute
                  ? 'Enter a 24-hour time, such as 13:30.'
                  : undefined
              }
              onChange={setTime}
            />
          </Stack>
        )}
      </Stack>
    </Picker>
  );
}

/** One press gives a new reminder after the last one came. */
function RemindAgain({
  task,
  zone,
  now,
  automaticMinutes,
  write,
}: {
  task: Task;
  zone: string;
  now: number;
  automaticMinutes: AutomaticReminderMinutes;
  write: Write;
}) {
  const [said, setSaid] = useState('');
  const row = useRef<HTMLDivElement>(null);
  const last = remindersToRepeat(task, now, zone, automaticMinutes);
  async function choose({ date, time }: { date: string; time: string }) {
    const reminder = { kind: 'absolute' as const, date, time };
    // The buttons go away, so the focus stays with the reminders.
    row.current?.parentElement
      ?.querySelector<HTMLElement>('[aria-haspopup="dialog"]')
      ?.focus();
    const isSaved = await write(
      last?.replaceId
        ? { kind: 'setReminder', id: last.replaceId, reminder }
        : {
            kind: 'addReminder',
            reminder: {
              ...reminder,
              id: generateUUID(),
              occurrenceId: task.occurrenceId,
              spent: false,
            },
          },
    );
    if (isSaved) setSaid(`Reminder set, ${dayLabel(date)}, ${time}`);
  }
  return (
    <div ref={row}>
      <span role="status" className="sr-only">
        {said}
      </span>
      {last && (
        <TaskFieldRow label="Remind again">
          <Inline gap={1} wrap>
            {laterTimes(now, zone).map((later) => (
              <Button
                key={later.label}
                variant="secondary"
                size="compact"
                onClick={() => void choose(later)}
              >
                {later.label}
              </Button>
            ))}
          </Inline>
        </TaskFieldRow>
      )}
    </div>
  );
}

export function TaskReminders({
  task,
  zone,
  now,
  automaticMinutes,
  readOnly,
  write,
}: {
  task: Task;
  zone: string;
  now: number;
  automaticMinutes: AutomaticReminderMinutes;
  readOnly: boolean;
  write: Write;
}) {
  return (
    <>
      {readOnly && task.reminders.length === 0 && (
        <TaskFieldRow label="Reminders">
          <Inline gap={2} padX={2}>
            <FieldValue icon={<BellIcon />}>None</FieldValue>
          </Inline>
        </TaskFieldRow>
      )}
      {task.reminders.map((reminder, index) => {
        const instant = reminderInstant(task, reminder, zone, automaticMinutes);
        const at = instant === null ? null : floatingTimeAt(instant, zone);
        const when =
          at &&
          (at.date === task.due?.date
            ? at.time
            : dayLabel(at.date) + ', ' + at.time);
        const value = reminderLabel(reminder, task.due, when);
        const label =
          reminder.kind === 'absolute' && reminder.spent
            ? value + ', past occurrence'
            : value;
        return (
          <TaskFieldRow
            key={reminder.id}
            label={index === 0 ? 'Reminders' : undefined}
          >
            <Inline gap={0} justify="between">
              <Inline gap={2} padX={2} className="min-w-0">
                <FieldValue icon={<BellIcon />}>{label}</FieldValue>
              </Inline>
              {!readOnly && (
                <Button
                  variant="ghost"
                  iconSize="row"
                  icon={<CloseIcon />}
                  label={'Remove reminder, ' + label}
                  onClick={() =>
                    void write({ kind: 'removeReminder', id: reminder.id })
                  }
                />
              )}
            </Inline>
          </TaskFieldRow>
        );
      })}
      {!readOnly && task.reminders.length < 10 && (
        <TaskFieldRow
          label={task.reminders.length === 0 ? 'Reminders' : undefined}
        >
          <ReminderButton
            due={task.due}
            zone={zone}
            occurrenceId={task.occurrenceId}
            save={(reminder) => write({ kind: 'addReminder', reminder })}
          />
        </TaskFieldRow>
      )}
      {!readOnly && (
        <RemindAgain
          task={task}
          zone={zone}
          now={now}
          automaticMinutes={automaticMinutes}
          write={write}
        />
      )}
    </>
  );
}
