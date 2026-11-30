import {
  BellIcon,
  CalendarIcon,
  CheckIcon,
  Inline,
  LinkIcon,
  RepeatIcon,
} from '@notesapp/ui';
import { floatingTimeAt, taskDueState, type Task } from '@notesapp/core';

const colours = [
  '',
  'border-danger',
  'border-priority-two',
  'border-accent',
  'border-edge-line',
];

export function TaskCheck({
  task,
  completed,
  disabled,
  change,
}: {
  task: Task;
  completed: boolean;
  disabled: boolean;
  change: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={change}
      aria-label={(completed ? 'Reopen ' : 'Complete ') + task.title}
      className="inline-flex size-6 coarse:size-touch-target shrink-0 items-center justify-center rounded-full focus-visible:outline-focus"
    >
      <span
        className={
          'inline-flex size-5 items-center justify-center rounded-full border-2 ' +
          colours[task.priority]
        }
      >
        {completed && <CheckIcon />}
      </span>
    </button>
  );
}
const shortDay = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const fullDay = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
export function dayLabel(date: string, full = false) {
  return (full ? fullDay : shortDay).format(new Date(date + 'T12:00:00Z'));
}
export function TaskFacts({
  task,
  now,
  zone,
  workspace,
}: {
  task: Task;
  now: number;
  zone: string;
  workspace?: string | undefined;
}) {
  const due = task.due;
  const state = taskDueState(task, now, zone);
  const frequency = task.repeat?.pattern.frequency;
  const source = task.source?.url && URL.parse(task.source.url);
  return (
    <Inline gap={2} wrap className="text-secondary text-muted">
      {due && (
        <Inline
          as="span"
          gap={1}
          className={
            state === 'overdue'
              ? 'text-danger'
              : state === 'today'
                ? 'text-success'
                : ''
          }
        >
          <CalendarIcon />
          {due.date === floatingTimeAt(now, zone).date
            ? 'Today'
            : dayLabel(due.date)}{' '}
          {due.time}
        </Inline>
      )}
      {!!task.reminders.length && (
        <Inline
          as="span"
          gap={1}
          aria-label={String(task.reminders.length) + ' reminders'}
        >
          <BellIcon />
          {task.reminders.length}
        </Inline>
      )}
      {frequency && (
        <Inline as="span" gap={1}>
          <RepeatIcon />
          {
            {
              daily: 'Daily',
              weekdays: 'Weekdays',
              weekly: 'Weekly',
              monthly: 'Monthly',
              yearly: 'Yearly',
            }[frequency]
          }
        </Inline>
      )}
      {source && (
        <Inline as="span" gap={1}>
          <LinkIcon />
          {source.hostname}
        </Inline>
      )}
      {workspace && <span>{workspace}</span>}
    </Inline>
  );
}
