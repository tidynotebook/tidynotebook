import { useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { floatingTimeAt, parseCalendarDate } from '@tidynotebook/core';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  HeaderSlot,
  IconButton,
  Inline,
  Stack,
  weekDayClassName,
} from '@tidynotebook/ui';
import { dayLabel } from './date-labels.ts';
import { counted, rowsForList } from './lists.ts';
import { useDayDrop, type TaskDrag } from './use-task-drag.ts';
import type { TaskListModel } from './use-task-list.ts';
import {
  stripDays,
  stripTitle,
  tasksPerDay,
  type StripDay,
} from './week-days.ts';

function moveBetweenDays(event: KeyboardEvent<HTMLButtonElement>) {
  const days = [
    ...(event.currentTarget.parentElement?.querySelectorAll('button') ?? []),
  ];
  const index = days.indexOf(event.currentTarget);
  const next = {
    ArrowLeft: index - 1,
    ArrowRight: index + 1,
    Home: 0,
    End: days.length - 1,
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  days[next]?.focus();
}

/** Brings the tasks of a day into view, with the focus on the first one. */
function showDay(date: string) {
  const section = document.querySelector(`main [data-task-day="${date}"]`);
  section
    ?.querySelector<HTMLElement>('[data-task-row]')
    ?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: 'start' });
}

function Day({
  day: { date, weekday, day },
  today,
  count,
  moving,
  tabStop,
  disabled,
  drag,
  focused,
  press,
  clear,
}: {
  day: StripDay;
  today: boolean;
  /** Unknown while the tasks load. */
  count: number | undefined;
  /** Whether a press moves the selected tasks to the day. */
  moving: boolean;
  tabStop: boolean;
  disabled: boolean;
  drag: TaskDrag;
  focused: () => void;
  press: () => void;
  /** Clears the selection. */
  clear: () => void;
}) {
  const { over, target } = useDayDrop(drag, date);
  const name = (today ? 'Today, ' : '') + dayLabel(date, true);
  const tasks =
    count === undefined ? '' : count ? `, ${counted(count)}` : ', no tasks';
  return (
    <button
      type="button"
      aria-label={(moving ? 'Move to ' : '') + name + tasks}
      aria-current={today ? 'date' : undefined}
      aria-disabled={disabled || undefined}
      tabIndex={tabStop ? 0 : -1}
      onFocus={focused}
      onClick={disabled ? undefined : press}
      {...target}
      className={weekDayClassName({ today, over })}
      onKeyDown={(event) => {
        if (moving && event.key === 'Escape') {
          event.preventDefault();
          clear();
        } else moveBetweenDays(event);
      }}
    >
      <span className="pointer-events-none text-group text-muted">
        {weekday}
      </span>
      <span className="pointer-events-none">{day}</span>
      <span className="pointer-events-none h-lh text-secondary text-muted">
        {count || ''}
      </span>
    </button>
  );
}

/**
 * A week of the Upcoming list. A press goes to the tasks of a day, or adds one
 * to a free day. Dragged or selected tasks move to the day.
 */
export function WeekStrip({ page }: { page: TaskListModel }) {
  const { view, picks, drag, changes, add } = page;
  const navigate = useNavigate();
  const [week, setWeek] = useState(0);
  const [focusedDay, setFocusedDay] = useState('');
  const today = parseCalendarDate(floatingTimeAt(page.now, view.zone).date);
  if (!today) return null;
  const days = stripDays(today, week);
  const todayDate = stripDays(today, 0)[0]?.date;
  const counts = tasksPerDay([...(page.openGroups ?? page.groups)]);
  const countOf = (date: string) =>
    page.loading
      ? undefined
      : date === todayDate
        ? rowsForList(
            'today',
            [...page.known.tasks.values()],
            [],
            page.accountId,
            page.now,
            view.zoneOf,
          ).length
        : (counts.get(date) ?? 0);
  const moved = drag.tasks?.length ?? picks.count;
  const tabStop = days.some(({ date }) => date === focusedDay)
    ? focusedDay
    : days[0]?.date;

  function press(date: string) {
    if (picks.count) void changes.reschedule(picks.tasks(), date);
    else if (date === todayDate)
      void navigate(`/w/${page.workspaceId}/tasks/today`);
    else if (counts.get(date)) showDay(date);
    else {
      add.send({ type: 'open', date });
      document.getElementById('task-title')?.focus();
    }
  }

  return (
    <Stack as="section" gap={1} aria-label="Week" className="bg-page">
      <Inline gap={2}>
        <span
          className="min-w-0 flex-1 truncate text-label text-muted"
          aria-live="polite"
        >
          {moved ? `Move ${counted(moved)} to a day` : stripTitle(days, today)}
        </span>
        <HeaderSlot targetWidth>
          <IconButton
            size="header"
            variant="ghost"
            label="Previous week"
            disabled={week === 0}
            glyph={<ChevronLeftIcon />}
            onClick={() => setWeek(week - 1)}
          />
        </HeaderSlot>
        <HeaderSlot targetWidth>
          <IconButton
            size="header"
            variant="ghost"
            label="Next week"
            glyph={<ChevronRightIcon />}
            onClick={() => setWeek(week + 1)}
          />
        </HeaderSlot>
      </Inline>
      <div role="toolbar" aria-label="Days" className="grid grid-cols-7">
        {days.map((day) => {
          const count = countOf(day.date);
          return (
            <Day
              key={day.date}
              day={day}
              today={day.date === todayDate}
              count={count}
              moving={picks.count > 0}
              tabStop={day.date === tabStop}
              disabled={
                page.readOnly &&
                !picks.count &&
                day.date !== todayDate &&
                !count
              }
              drag={drag}
              focused={() => setFocusedDay(day.date)}
              press={() => press(day.date)}
              clear={picks.clear}
            />
          );
        })}
      </div>
    </Stack>
  );
}
