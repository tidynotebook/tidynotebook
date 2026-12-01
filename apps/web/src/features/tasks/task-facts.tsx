import {
  BellIcon,
  CalendarIcon,
  CheckIcon,
  Inline,
  LinkIcon,
  RepeatIcon,
  PriorityMark,
  taskBoxClassName,
} from '@notesapp/ui';
import {
  floatingTimeAt,
  taskDueState,
  type RepeatRule,
  type Task,
  type TaskCompletion,
  type TaskDue,
} from '@notesapp/core';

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
      className="inline-flex size-6 coarse:size-touch-target shrink-0 items-center justify-center rounded-sm focus-visible:outline-focus"
    >
      <span
        className={
          'inline-flex items-center justify-center ' +
          taskBoxClassName(completed)
        }
      >
        {completed && <CheckIcon />}
      </span>
    </button>
  );
}
const shortDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const fullDay = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
export function dayLabel(date: string, full = false) {
  return (full ? fullDay : shortDay).format(new Date(date + 'T12:00:00Z'));
}
export function deadlineLabel(due: TaskDue, now: number, zone: string) {
  const day =
    due.date === floatingTimeAt(now, zone).date ? 'Today' : dayLabel(due.date);
  return due.time ? day + ', ' + due.time : day;
}
const weekdayNames = [
  '',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

export function repeatLabel(rule: RepeatRule) {
  const { pattern, interval } = rule;
  const period = interval === 1 ? '' : ' every ' + interval + ' ';
  switch (pattern.frequency) {
    case 'daily':
      return interval === 1 ? 'Daily' : 'Every ' + interval + ' days';
    case 'weekdays':
      return interval === 1 ? 'Weekdays' : 'Weekdays' + period + 'weeks';
    case 'weekly':
      return (
        pattern.weekdays.map((d) => weekdayNames[d]).join(', ') +
        (interval === 1 ? '' : period + 'weeks')
      );
    case 'monthly': {
      const on = pattern.on;
      const day =
        'day' in on
          ? on.day === 'last'
            ? 'Last day'
            : 'Day ' + on.day
          : (on.ordinal === 'last'
              ? 'Last'
              : ['', 'First', 'Second', 'Third', 'Fourth'][on.ordinal]) +
            ' ' +
            weekdayNames[on.weekday];
      return day + (interval === 1 ? ' of each month' : period + 'months');
    }
    case 'yearly':
      return interval === 1 ? 'Yearly' : 'Every ' + interval + ' years';
  }
}

export function TaskFacts({
  task,
  now,
  zone,
  workspace,
  completion,
}: {
  task: Task;
  now: number;
  zone: string;
  workspace?: string | undefined;
  completion?: TaskCompletion | undefined;
}) {
  const due = completion ? completion.due : task.due;
  const state = completion ? undefined : taskDueState(task, now, zone);
  const source = task.source?.url && URL.parse(task.source.url);
  return (
    <Inline gap={2} wrap className="text-secondary text-muted">
      {task.priority !== 4 && (
        <Inline as="span" gap={1}>
          <PriorityMark priority={task.priority} />P{task.priority}
        </Inline>
      )}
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
          {deadlineLabel(due, now, zone)}
        </Inline>
      )}
      {!!task.reminders.length && (
        <Inline
          as="span"
          gap={1}
          aria-label={
            task.reminders.length === 1
              ? '1 reminder'
              : String(task.reminders.length) + ' reminders'
          }
        >
          <BellIcon />
          {task.reminders.length}
        </Inline>
      )}
      {task.repeat && (
        <Inline as="span" gap={1}>
          <RepeatIcon />
          {repeatLabel(task.repeat)}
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
