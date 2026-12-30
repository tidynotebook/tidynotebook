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
  Notice,
  PlusIcon,
  Picker,
  Segment,
  SegmentedControl,
  Stack,
  TextField,
  SelectField,
} from '@tidynotebook/ui';
import { useNow } from '../../shell/now.ts';
import { dayLabel } from './date-labels.ts';
import { moveTaskChoiceFocus } from './task-choice-focus.ts';
import { TaskFieldRow } from './task-choices.tsx';
import { TaskCalendar } from './task-calendar.tsx';
import { laterTimes, remindersToRepeat } from './remind-again.ts';
import { useTaskParser } from './parser.ts';
import {
  absoluteReminderTime,
  clockTime,
  firstBefore,
  reminderProblem,
  remindersByTime,
  timeBeforeDeadline,
} from './reminder-time.ts';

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
  task: Task;
  zone: string;
  save: (value: TaskReminder) => Promise<unknown>;
};

function ReminderButton(fields: ReminderFields) {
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
        <AddReminder {...fields} id={id} anchor={anchor} close={close} />
      )}
    </>
  );
}

type NewReminder =
  | Omit<Extract<TaskReminder, { kind: 'relative' }>, 'id'>
  | Omit<Extract<TaskReminder, { kind: 'absolute' }>, 'id'>;

/** What the person chose for a time before the deadline. */
type Before = { offset: string; amount: string; unit: string };
/** What the person chose for a fixed time, as it is in the fields. */
type Moment = { date: string; time: string };

function minutesOf({ offset, amount, unit }: Before): number | undefined {
  if (offset !== 'custom') return Number(offset);
  const minutes = Number(amount) * (unit === 'hours' ? 60 : 1);
  return amount && Number.isInteger(minutes) && minutes >= 0 && minutes <= 40320
    ? minutes
    : undefined;
}

function TimeBefore({
  id,
  due,
  zone,
  before,
  minutes,
  change,
}: {
  id: string;
  due: TaskDue | null;
  zone: string;
  before: Before;
  minutes: number | undefined;
  change: (before: Before) => void;
}) {
  const { offset, amount, unit } = before;
  function comesAt(minutes: number) {
    const at = due ? timeBeforeDeadline(due, minutes, zone) : null;
    if (!at) return undefined;
    const time = 'offset' in at ? at.time + ' ' + at.offset : at.time;
    return at.date === due?.date ? time : dayLabel(at.date) + ', ' + time;
  }
  return (
    <>
      <Stack
        gap={0}
        role="menu"
        aria-label="Time before the deadline"
        onKeyDown={(event) => moveTaskChoiceFocus(event, event.currentTarget)}
      >
        {[
          ...[0, 10, 60, 1440].map((value) => ({
            id: String(value),
            label: offsetLabel(value),
            hint: comesAt(value),
          })),
          {
            id: 'custom',
            label: 'Custom',
            hint:
              offset === 'custom' && minutes !== undefined
                ? comesAt(minutes)
                : undefined,
          },
        ].map((item) => (
          <ChoiceRow
            key={item.id}
            item={{
              ...item,
              selected: offset === item.id,
              onSelect: () => change({ ...before, offset: item.id }),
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
            value={amount}
            onChange={(amount) => change({ ...before, amount })}
          />
          <SelectField
            id={id + '-unit'}
            label="Unit"
            value={unit}
            onChange={(unit) => change({ ...before, unit })}
            options={[
              { value: 'minutes', label: 'Minutes' },
              { value: 'hours', label: 'Hours' },
            ]}
          />
        </Grid>
      )}
    </>
  );
}

function FixedTime({
  id,
  now,
  zone,
  moment,
  time,
  change,
}: {
  id: string;
  now: number;
  zone: string;
  moment: Moment;
  /** The time of the field in 24 hours, or nothing. */
  time: string | undefined;
  change: (moment: Moment) => void;
}) {
  const { date } = moment;
  const typed = moment.time.trim();
  return (
    <Stack gap={2}>
      <Inline gap={2} justify="between" className="text-body">
        <span className="text-label">Date</span>
        <span aria-live="polite">
          {date ? dayLabel(date) : 'Choose a date'}
        </span>
      </Inline>
      <TaskCalendar
        now={now}
        zone={zone}
        date={date}
        change={(date) => change({ ...moment, date })}
      />
      <TextField
        id={id + '-time'}
        label="Time"
        placeholder="HH:MM"
        value={moment.time}
        hint={time === typed ? undefined : time}
        error={
          typed && !time ? 'Enter a time, such as 5pm or 13:30.' : undefined
        }
        onChange={(time) => change({ ...moment, time })}
      />
    </Stack>
  );
}

/** On a phone the fields can fill the sheet down to its footer. */
function bringIntoView(message: HTMLElement | null): void {
  message?.scrollIntoView({ block: 'nearest' });
}

function AddReminder({
  task,
  zone,
  save,
  close,
  id,
  anchor,
}: ReminderFields & {
  close: () => void;
  id: string;
  anchor: RefObject<HTMLButtonElement | null>;
}) {
  const { due } = task;
  const clock = useNow();
  const [pressedAt, setPressedAt] = useState(0);
  const now = Math.max(clock, pressedAt);
  const problemOf = (fields: NewReminder, at: number) =>
    reminderProblem({ ...fields, id: '' }, task, zone, at);
  const [kind, setKind] = useState(due?.time ? 'relative' : 'absolute');
  const [before, setBefore] = useState<Before>(() =>
    firstBefore(task, zone, now),
  );
  const [moment, setMoment] = useState<Moment>({
    date: due?.date ?? '',
    time: due?.time ?? '09:00',
  });
  const { parser } = useTaskParser();
  const minutes = due?.time ? minutesOf(before) : undefined;
  const time = clockTime(moment.time, parser);
  const day = moment.date || floatingTimeAt(now, zone).date;
  const absolute = time && absoluteReminderTime(day, time);
  const [busy, setBusy] = useState(false);
  const fields: NewReminder | undefined =
    kind === 'relative'
      ? minutes === undefined
        ? undefined
        : { kind: 'relative', minutes }
      : moment.date && absolute
        ? {
            kind: 'absolute',
            ...absolute,
            occurrenceId: task.occurrenceId,
            spent: false,
          }
        : undefined;
  const problem = fields && problemOf(fields, now);
  async function add() {
    if (!fields || busy) return;
    // The time can end after the last step of the clock.
    const pressed = Date.now();
    setPressedAt(pressed);
    if (problemOf(fields, pressed)) return;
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
            busy={busy}
            disabled={!fields || !!problem}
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
          <TimeBefore
            id={id}
            due={due}
            zone={zone}
            before={before}
            minutes={minutes}
            change={setBefore}
          />
        ) : (
          <FixedTime
            id={id}
            now={now}
            zone={zone}
            moment={moment}
            time={time}
            change={setMoment}
          />
        )}
        {problem && (
          <div key={problem} ref={bringIntoView}>
            <Notice compact message={problem} />
          </div>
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
  const box = useRef<HTMLDivElement>(null);
  function remove(id: string, button: HTMLButtonElement) {
    const buttons = Array.from(
      box.current?.querySelectorAll<HTMLButtonElement>(
        '[data-remove-reminder], [aria-haspopup="dialog"]',
      ) ?? [],
    );
    const at = buttons.indexOf(button);
    // The button goes away, so the focus stays with the reminders.
    (buttons[at + 1] ?? buttons[at - 1])?.focus();
    void write({ kind: 'removeReminder', id });
  }
  return (
    <div ref={box}>
      {readOnly && task.reminders.length === 0 && (
        <TaskFieldRow label="Reminders">
          <Inline gap={2} padX={2}>
            <FieldValue icon={<BellIcon />}>None</FieldValue>
          </Inline>
        </TaskFieldRow>
      )}
      {remindersByTime(task, zone, automaticMinutes).map((reminder, index) => {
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
                  data-remove-reminder
                  onClick={({ currentTarget }) =>
                    remove(reminder.id, currentTarget)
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
            task={task}
            zone={zone}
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
    </div>
  );
}
