import type { MouseEventHandler } from 'react';
import {
  BellIcon,
  CalendarIcon,
  CheckIcon,
  Inline,
  LinkIcon,
  RepeatIcon,
  PriorityMark,
  taskBoxClassName,
  taskCheckTargetClassName,
} from '@notesapp/ui';
import {
  taskDueState,
  type RepeatRule,
  type Task,
  type TaskCompletion,
} from '@notesapp/core';
import { sourceAddress, sourceHost } from './source-link.ts';
import { deadlineLabel } from './date-labels.ts';

export { deadlineLabel } from './date-labels.ts';

export function TaskCheck({
  task,
  completed,
  checking = false,
  disabled,
  change,
}: {
  task: Task;
  completed: boolean;
  checking?: boolean;
  disabled: boolean;
  change: MouseEventHandler<HTMLButtonElement>;
}) {
  const checked = completed || checking;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={change}
      aria-label={(checked ? 'Reopen ' : 'Complete ') + task.title}
      className={taskCheckTargetClassName()}
    >
      <span
        data-task-check-pulse={checking ? '' : undefined}
        className={
          'inline-flex items-center justify-center ' + taskBoxClassName(checked)
        }
      >
        <CheckIcon
          className={
            checked
              ? undefined
              : 'stroke-transparent forced-colors:forced-color-adjust-none'
          }
        />
      </span>
    </button>
  );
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

export function repeatLabel(rule: RepeatRule, compact = false) {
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
      if (compact && interval === 1 && 'ordinal' in on)
        return (
          (on.ordinal === 'last'
            ? 'Last'
            : ['', '1st', '2nd', '3rd', '4th'][on.ordinal]) +
          ' ' +
          weekdayNames[on.weekday]
        );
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
  displayZone,
  overdueGroup,
  workspace,
  completion,
}: {
  task: Task;
  now: number;
  zone: string;
  displayZone: string;
  overdueGroup: boolean;
  workspace?: string | undefined;
  completion?: TaskCompletion | undefined;
}) {
  const due = completion ? completion.due : task.due;
  const state = completion ? undefined : taskDueState(task, now, zone);
  const source = sourceAddress(task.source?.url);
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
          <CalendarIcon className="size-icon-property shrink-0" />
          <span>
            {state === 'overdue' && !overdueGroup && 'Overdue, '}
            {deadlineLabel(due, now, zone, displayZone)}
          </span>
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
          <BellIcon className="size-icon-property shrink-0" />
          {task.reminders.length}
        </Inline>
      )}
      {task.repeat && (
        <Inline as="span" gap={1}>
          <RepeatIcon className="size-icon-property shrink-0" />
          {repeatLabel(task.repeat)}
        </Inline>
      )}
      {source && (
        <Inline as="span" gap={1} className="min-w-0">
          <LinkIcon className="size-icon-property shrink-0" />
          <span className="truncate">{sourceHost(source)}</span>
        </Inline>
      )}
      {workspace && <span className="min-w-0 truncate">{workspace}</span>}
    </Inline>
  );
}
