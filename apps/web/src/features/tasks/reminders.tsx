import { useId, useRef, useState } from 'react';
import {
  floatingTimeAt,
  generateUUID,
  reminderInstant,
  type AutomaticReminderMinutes,
  type Task,
} from '@notesapp/core';
import type { UpdateTaskInput } from '@notesapp/api-client';
import {
  BellIcon,
  Button,
  FieldPopover,
  Inline,
  PlusIcon,
  SelectField,
  Stack,
  TextField,
  fieldClassName,
} from '@notesapp/ui';
import { dayLabel } from './task-facts.tsx';

type Write = (command: UpdateTaskInput['command']) => Promise<void>;

function offsetLabel(minutes: number) {
  if (minutes === 0) return 'At the deadline';
  const unit =
    minutes % 1440 === 0 ? 'day' : minutes % 60 === 0 ? 'hour' : 'minute';
  const count = minutes / (unit === 'day' ? 1440 : unit === 'hour' ? 60 : 1);
  return count + ' ' + unit + (count === 1 ? '' : 's') + ' before';
}

function AddReminder({
  task,
  write,
  close,
}: {
  task: Task;
  write: Write;
  close: () => void;
}) {
  const id = useId();
  const [kind, setKind] = useState(task.due?.time ? 'relative' : 'absolute');
  const [offset, setOffset] = useState('60');
  const [custom, setCustom] = useState('');
  const [date, setDate] = useState(task.due?.date ?? '');
  const [time, setTime] = useState(task.due?.time ?? '09:00');
  const [busy, setBusy] = useState(false);
  const minutes = offset === 'custom' ? custom : offset;
  const valid =
    kind === 'relative'
      ? !!task.due?.time &&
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
            occurrenceId: task.occurrenceId,
            spent: false,
          };
    try {
      await write({ kind: 'addReminder', reminder });
      close();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack gap={2} pad={2}>
      <SelectField
        id={id + '-kind'}
        label="Reminder type"
        value={kind}
        onChange={setKind}
        options={[
          ...(task.due?.time
            ? [{ value: 'relative', label: 'Before the deadline' }]
            : []),
          { value: 'absolute', label: 'At a time' },
        ]}
      />
      {kind === 'relative' ? (
        <>
          <SelectField
            id={id + '-offset'}
            label="When"
            value={offset}
            onChange={setOffset}
            options={[
              ...[0, 10, 60, 1440].map((value) => ({
                value: String(value),
                label: offsetLabel(value),
              })),
              { value: 'custom', label: 'Custom' },
            ]}
          />
          {offset === 'custom' && (
            <TextField
              id={id + '-minutes'}
              label="Minutes before"
              inputType="number"
              value={custom}
              onChange={setCustom}
            />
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
  const id = useId(),
    anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  function close() {
    setOpen(false);
    anchor.current?.focus();
  }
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
        <Button
          ref={anchor}
          variant="ghost"
          size="compact"
          icon={<PlusIcon />}
          ariaControls={id}
          ariaExpanded={open}
          ariaHasPopup="dialog"
          onClick={() => setOpen(!open)}
        >
          Add reminder
        </Button>
      )}
      {open && (
        <FieldPopover
          id={id}
          label="Add reminder"
          anchor={anchor}
          onClose={close}
        >
          <AddReminder task={task} write={write} close={close} />
        </FieldPopover>
      )}
    </Stack>
  );
}
