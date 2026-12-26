import { useId, useRef, type KeyboardEvent } from 'react';
import { floatingTimeAt, parseCalendarDate } from '@tidynotebook/core';
import { ListRow, Picker, Stack } from '@tidynotebook/ui';
import { useNow } from '../../shell/now.ts';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { dayLabel } from './date-labels.ts';
import { canRemoveDate, quickDates } from './schedule.ts';
import { TaskCalendar } from './task-calendar.tsx';
import { pickedDateId } from './task-panel-field.ts';
import type { DateRequest } from './use-task-changes.ts';

function moveBetweenRows(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const rows = [...event.currentTarget.querySelectorAll('button')];
  const index = rows.findIndex((row) => row === document.activeElement);
  if (index < 0) return;
  event.preventDefault();
  rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
}

/** Moves the tasks to the day that the person chooses, with one press. */
export function TaskDatePicker({
  request: { tasks, opener },
  zone,
  close,
  choose,
}: {
  request: DateRequest;
  zone: string;
  close: () => void;
  choose: (date: string | null) => void;
}) {
  const id = useId();
  const now = useNow();
  const [task] = tasks;
  // The row is as wide as the page, so the picker opens at its actions, or at
  // the action for all picked rows.
  const anchor = useRef(
    (tasks.length > 1 ? document.getElementById(pickedDateId) : null) ??
      (task &&
        taskRowElement(task)?.querySelector<HTMLElement>(
          '[aria-haspopup="menu"]',
        )) ??
      opener,
  );
  const shared = tasks.every((other) => other.due?.date === task?.due?.date)
    ? task?.due?.date
    : undefined;
  const today = parseCalendarDate(floatingTimeAt(now, zone).date);
  function finish() {
    close();
    opener?.focus({ preventScroll: true });
  }
  function pick(date: string | null) {
    finish();
    choose(date);
  }
  return (
    <Picker id={id} label="Reschedule" anchor={anchor} onClose={finish}>
      <Stack gap={2}>
        <Stack
          as="section"
          aria-label="Quick dates"
          gap={0}
          onKeyDown={moveBetweenRows}
        >
          {today &&
            quickDates(today).map(({ label, date }) => (
              <ListRow
                key={label}
                as="button"
                density="menu"
                contentEdge
                label={<span>{label}</span>}
                value={dayLabel(date)}
                aria-current={shared === date ? 'date' : undefined}
                onClick={() => pick(date)}
              />
            ))}
          {tasks.every(canRemoveDate) && (
            <ListRow
              as="button"
              density="menu"
              contentEdge
              label={<span>No date</span>}
              onClick={() => pick(null)}
            />
          )}
        </Stack>
        {tasks.some(({ repeat }) => repeat) && (
          <p className="text-secondary text-muted">
            {tasks.length > 1
              ? 'Of a task that repeats, only this occurrence moves.'
              : 'Only this occurrence moves.'}
          </p>
        )}
        <TaskCalendar now={now} zone={zone} date={shared ?? ''} change={pick} />
      </Stack>
    </Picker>
  );
}
