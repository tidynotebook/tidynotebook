import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { floatingTimeAt, parseCalendarDate } from '@tidynotebook/core';
import { ListRow, Picker, Stack } from '@tidynotebook/ui';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import { dayLabel } from './date-labels.ts';
import { canRemoveDate, quickDates } from './schedule.ts';
import { TaskCalendar } from './task-calendar.tsx';
import type { DateRequest } from './use-task-changes.ts';

function moveBetweenRows(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const rows = [...event.currentTarget.querySelectorAll('button')];
  const index = rows.findIndex((row) => row === document.activeElement);
  if (index < 0) return;
  event.preventDefault();
  rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
}

/** Moves a task to the day that the person chooses, with one press. */
export function TaskDatePicker({
  request: { task, opener },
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
  const [now] = useState(Date.now);
  // The row is as wide as the page, so the picker opens at its actions.
  const anchor = useRef(
    taskRowElement(task)?.querySelector<HTMLElement>(
      '[aria-haspopup="menu"]',
    ) ?? opener,
  );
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
                aria-current={task.due?.date === date ? 'date' : undefined}
                onClick={() => pick(date)}
              />
            ))}
          {canRemoveDate(task) && (
            <ListRow
              as="button"
              density="menu"
              contentEdge
              label={<span>No date</span>}
              onClick={() => pick(null)}
            />
          )}
        </Stack>
        {task.repeat && (
          <p className="text-secondary text-muted">
            Only this occurrence moves.
          </p>
        )}
        <TaskCalendar
          now={now}
          zone={zone}
          date={task.due?.date ?? ''}
          change={pick}
        />
      </Stack>
    </Picker>
  );
}
