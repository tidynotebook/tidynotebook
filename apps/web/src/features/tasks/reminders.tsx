import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  floatingTimeAt,
  generateUUID,
  reminderInstant,
  type AutomaticReminderMinutes,
  type Task,
} from '@notesapp/core';
import type {
  UpdateTaskInput,
  TaskReminder,
  TaskDue,
} from '@notesapp/api-client';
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
} from '@notesapp/ui';
import { dayLabel } from './date-labels.ts';
import { moveTaskChoiceFocus, TaskFieldRow } from './task-choices.tsx';
import { TaskCalendar } from './task-calendar.tsx';
import { absoluteReminderTime, timeBeforeDeadline } from './reminder-time.ts';

type Write = (command: UpdateTaskInput['command']) => Promise<void>;

export function offsetLabel(minutes: number) {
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
  save: (value: TaskReminder) => Promise<void>;
};

export function ReminderButton({
  due,
  zone,
  occurrenceId,
  save,
  draft,
}: ReminderFields & {
  draft?: {
    reminders: readonly TaskReminder[];
    remove: (id: string) => void;
  };
}) {
  const id = useId(),
    anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const removedIndex = useRef<number | null>(null);
  const reminders = draft?.reminders ?? [];
  useLayoutEffect(() => {
    if (removedIndex.current === null) return;
    const controls = picker.current?.querySelectorAll<HTMLElement>(
      'button:enabled, input:enabled, select:enabled',
    );
    const next = controls?.[removedIndex.current] ?? controls?.[0];
    removedIndex.current = null;
    next?.focus();
  }, [reminders.length]);
  function close() {
    setOpen(false);
    anchor.current?.focus();
  }
  const value =
    reminders.length === 1 && reminders[0]
      ? reminderLabel(reminders[0], due)
      : reminders.length
        ? reminders.length + ' reminders'
        : 'Reminder';
  return (
    <>
      <Button
        ref={anchor}
        variant="ghost"
        size={draft ? 'property' : 'field'}
        icon={draft ? <BellIcon /> : <PlusIcon />}
        className={draft && !reminders.length ? 'text-muted!' : undefined}
        label={draft && reminders.length ? 'Reminder, ' + value : undefined}
        ariaControls={id}
        ariaExpanded={open}
        ariaHasPopup="dialog"
        onClick={() => setOpen(!open)}
      >
        {draft ? value : 'Add reminder'}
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
          canAdd={reminders.length < 10}
        >
          {reminders.length > 0 && (
            <div ref={picker}>
              {draft &&
                reminders.map((reminder, index) => (
                  <Button
                    key={reminder.id}
                    size="compact"
                    variant="ghost"
                    onClick={() => {
                      removedIndex.current = index;
                      draft.remove(reminder.id);
                    }}
                  >
                    Remove{' '}
                    {reminder.kind === 'absolute'
                      ? dayLabel(reminder.date) + ', ' + reminder.time
                      : reminder.kind === 'relative'
                        ? offsetLabel(reminder.minutes)
                        : 'automatic reminder'}
                  </Button>
                ))}
            </div>
          )}
        </AddReminder>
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
  canAdd,
  children,
}: ReminderFields & {
  close: () => void;
  id: string;
  anchor: RefObject<HTMLButtonElement | null>;
  canAdd: boolean;
  children: ReactNode;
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
        canAdd && (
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
        )
      }
    >
      {children}
      {canAdd && (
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
              <TaskCalendar
                now={now}
                zone={zone}
                date={date}
                change={setDate}
              />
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
      )}
    </Picker>
  );
}

export function TaskReminders({
  task,
  zone,
  automaticMinutes,
  readOnly,
  write,
}: {
  task: Task;
  zone: string;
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
    </>
  );
}
