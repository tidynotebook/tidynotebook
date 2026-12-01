import { TaskPicker } from './picker.tsx';
import { useId, useLayoutEffect, useRef, useState } from 'react';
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
  Inline,
  PlusIcon,
  Stack,
  TextField,
  SelectField,
  fieldClassName,
} from '@notesapp/ui';
import { dayLabel } from './task-facts.tsx';

type Write = (command: UpdateTaskInput['command']) => Promise<void>;

export function offsetLabel(minutes: number) {
  if (minutes === 0) return 'At the deadline';
  const unit =
    minutes % 1440 === 0 ? 'day' : minutes % 60 === 0 ? 'hour' : 'minute';
  const count = minutes / (unit === 'day' ? 1440 : unit === 'hour' ? 60 : 1);
  return count + ' ' + unit + (count === 1 ? '' : 's') + ' before';
}

type ReminderFields = {
  due: TaskDue | null;
  occurrenceId: string;
  save: (value: TaskReminder) => Promise<void>;
};

export function ReminderButton({
  due,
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
  function reminderValue(reminder: TaskReminder) {
    if (reminder.kind === 'absolute')
      return reminder.date === due?.date
        ? reminder.time
        : dayLabel(reminder.date) + ', ' + reminder.time;
    if (reminder.kind === 'automatic') return 'Automatic';
    return offsetLabel(reminder.minutes);
  }
  const value =
    reminders.length === 1 && reminders[0]
      ? reminderValue(reminders[0])
      : reminders.length
        ? reminders.length + ' reminders'
        : 'Reminder';
  return (
    <>
      <Button
        ref={anchor}
        variant="ghost"
        size={draft ? 'property' : 'compact'}
        icon={draft ? <BellIcon /> : <PlusIcon />}
        className={
          draft ? (reminders.length ? undefined : 'text-muted!') : 'self-start'
        }
        label={draft && reminders.length ? 'Reminder, ' + value : undefined}
        ariaControls={id}
        ariaExpanded={open}
        ariaHasPopup="dialog"
        onClick={() => setOpen(!open)}
      >
        {draft ? value : 'Add reminder'}
      </Button>
      {open && (
        <TaskPicker
          id={id}
          label="Add reminder"
          anchor={anchor}
          onClose={close}
        >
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
            {reminders.length < 10 && (
              <AddReminder
                due={due}
                occurrenceId={occurrenceId}
                save={save}
                close={close}
              />
            )}
          </div>
        </TaskPicker>
      )}
    </>
  );
}

function AddReminder({
  due,
  occurrenceId,
  save,
  close,
}: ReminderFields & { close: () => void }) {
  const id = useId();
  const [kind, setKind] = useState(due?.time ? 'relative' : 'absolute');
  const [offset, setOffset] = useState('60');
  const [custom, setCustom] = useState('');
  const [date, setDate] = useState(due?.date ?? '');
  const [time, setTime] = useState(due?.time ?? '09:00');
  const [busy, setBusy] = useState(false);
  const [unit, setUnit] = useState('minutes');
  const minutes =
    offset === 'custom'
      ? custom && String(Number(custom) * (unit === 'hours' ? 60 : 1))
      : offset;
  const valid =
    kind === 'relative'
      ? !!due?.time &&
        minutes !== '' &&
        Number.isInteger(Number(minutes)) &&
        Number(minutes) >= 0 &&
        Number(minutes) <= 40320
      : !!date && !!time;
  async function add() {
    if (!valid || busy) return;
    setBusy(true);
    const reminder =
      kind === 'relative'
        ? {
            kind: 'relative' as const,
            id: generateUUID(),
            minutes: Number(minutes),
          }
        : {
            kind: 'absolute' as const,
            id: generateUUID(),
            date,
            time,
            occurrenceId: occurrenceId,
            spent: false,
          };
    try {
      await save(reminder);
      close();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack gap={2} pad={2}>
      <Inline gap={1} wrap>
        <Button
          variant={kind === 'relative' ? 'secondary' : 'ghost'}
          size="compact"
          disabled={!due?.time}
          ariaPressed={kind === 'relative'}
          onClick={() => setKind('relative')}
        >
          Before the deadline
        </Button>
        <Button
          variant={kind === 'absolute' ? 'secondary' : 'ghost'}
          size="compact"
          ariaPressed={kind === 'absolute'}
          onClick={() => setKind('absolute')}
        >
          At a time
        </Button>
      </Inline>
      {kind === 'relative' ? (
        <>
          {[0, 10, 60, 1440].map((value) => (
            <Button
              key={value}
              className="justify-start! aria-pressed:bg-accent-surface"
              variant="ghost"
              size="compact"
              ariaPressed={offset === String(value)}
              onClick={() => setOffset(String(value))}
            >
              {offsetLabel(value)}
            </Button>
          ))}
          <Button
            className="justify-start! aria-pressed:bg-accent-surface"
            variant="ghost"
            size="compact"
            ariaExpanded={offset === 'custom'}
            onClick={() => setOffset('custom')}
          >
            Custom
          </Button>
          {offset === 'custom' && (
            <Stack gap={1}>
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
            </Stack>
          )}
        </>
      ) : (
        <Stack gap={2}>
          <label>
            Date
            <input
              className={fieldClassName()}
              type="date"
              value={date}
              onChange={(event) => setDate(event.currentTarget.value)}
            />
          </label>
          <label>
            Time
            <input
              className={fieldClassName()}
              type="time"
              value={time}
              onChange={(event) => setTime(event.currentTarget.value)}
            />
          </label>
        </Stack>
      )}
      <Inline gap={2} justify="between">
        <Button size="compact" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button
          size="compact"
          disabled={!valid || busy}
          onClick={() => void add()}
        >
          Add reminder
        </Button>
      </Inline>
    </Stack>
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
    <Stack gap={1}>
      {readOnly && task.reminders.length === 0 && <span>None</span>}
      {task.reminders.map((reminder) => {
        const instant = reminderInstant(task, reminder, zone, automaticMinutes);
        const at = instant === null ? null : floatingTimeAt(instant, zone);
        const when =
          at &&
          (at.date === task.due?.date
            ? at.time
            : dayLabel(at.date) + ', ' + at.time);
        const label =
          reminder.kind === 'automatic'
            ? 'Automatic'
            : reminder.kind === 'absolute'
              ? dayLabel(reminder.date) + ', ' + reminder.time
              : offsetLabel(reminder.minutes);
        return (
          <Inline key={reminder.id} gap={2} justify="between">
            <Stack gap={0}>
              <Inline gap={1}>
                <BellIcon />
                {reminder.kind === 'absolute' ? label : (when ?? label)}
              </Inline>
              {when && reminder.kind !== 'absolute' && (
                <span className="text-secondary text-muted">{label}</span>
              )}
              {reminder.kind === 'absolute' && reminder.spent && (
                <span className="text-secondary text-muted">
                  Past occurrence
                </span>
              )}
            </Stack>
            {!readOnly && (
              <Button
                variant="ghost"
                size="compact"
                label={'Remove reminder, ' + label}
                onClick={() =>
                  void write({ kind: 'removeReminder', id: reminder.id })
                }
              >
                Remove
              </Button>
            )}
          </Inline>
        );
      })}
      {!readOnly && task.reminders.length < 10 && (
        <ReminderButton
          due={task.due}
          occurrenceId={task.occurrenceId}
          save={(reminder) => write({ kind: 'addReminder', reminder })}
        />
      )}
    </Stack>
  );
}
