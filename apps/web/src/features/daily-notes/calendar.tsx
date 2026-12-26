import {
  IconButton,
  Inline,
  Inset,
  Stack,
  calendarDayClassName,
  calendarNoteMarkClassName,
  ChevronLeftIcon,
  ChevronRightIcon,
  Button,
  HeaderSlot,
} from '@tidynotebook/ui';

/**
 * The calendar view of the sidebar.
 *
 * The month title opens today's note. Previous month and Next month stay beside it. The
 * month is a date grid in the WAI-ARIA pattern: a table with the grid role,
 * one button for each day, and one day in the tab order at a time. The arrow
 * keys, Home, End, Page Up and Page Down move that day, and a press or Enter
 * opens the note of the day. The day of the open daily note is the selected
 * day, so the calendar states where the person is, as the tree does.
 *
 * `lib/calendar-month.ts` decides every move and every word. The title row
 * reads the row recipe and a day reads `calendarDayClassName`.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  addMonths,
  sameCalendarDate,
  type CalendarDate,
} from '@tidynotebook/core';

import {
  dateAfterKey,
  dayName,
  firstDayOfLocale,
  isCalendarKey,
  monthOf,
  monthTitle,
  monthWeeks,
  weekdayNames,
  weekdayOrder,
  type CalendarMonth,
} from '../../lib/calendar-month.ts';

/** The key of one day, for a list and for the button to focus. */
function dayKey(date: CalendarDate): string {
  return `${String(date.year)}-${String(date.month)}-${String(date.day)}`;
}

type SidebarCalendarProps = {
  readonly today: CalendarDate;
  readonly todayLabel?: string;
  readonly contentEdge?: boolean;
  /** The date of the open daily note, or `null` when none is open. */
  readonly openNoteDate: CalendarDate | null;
  /** The days of one month that hold a daily note. */
  readonly daysWithNotes: (month: CalendarMonth) => ReadonlySet<number>;
  readonly onOpen: (date: CalendarDate) => void;
  /** What the month title does, when it is more than a press on today. */
  readonly onToday?: (date: CalendarDate) => void;
};

/** The month of daily notes, and the way to open the note of one day. */
export function SidebarCalendar({
  today,
  openNoteDate,
  daysWithNotes,
  onOpen,
  onToday = onOpen,
  contentEdge = false,
  todayLabel = "Open today's note",
}: SidebarCalendarProps): ReactNode {
  const firstDay = firstDayOfLocale(navigator.language);
  const [selected, setSelected] = useState<CalendarDate>(openNoteDate ?? today);
  const month = monthOf(selected);
  const { year, month: monthNumber } = month;
  const weeks = useMemo(
    () => monthWeeks({ year, month: monthNumber }, firstDay),
    [year, monthNumber, firstDay],
  );
  const marked = daysWithNotes(month);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  // A key moves the selection and the focus with it. A change of the month
  // with its buttons leaves the focus where the person put it.
  const moveFocus = useRef(false);

  // A daily note that opens from any surface selects its day.
  const openKey = openNoteDate === null ? null : dayKey(openNoteDate);
  const openDateRef = useRef(openNoteDate);
  openDateRef.current = openNoteDate;
  useEffect(() => {
    const date = openDateRef.current;
    if (date !== null) setSelected(date);
  }, [openKey]);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    buttons.current.get(dayKey(selected))?.focus();
  }, [selected]);

  const openDay = (date: CalendarDate, open = onOpen): void => {
    setSelected(date);
    open(date);
  };

  return (
    <Stack gap={1} as="section" aria-label="Calendar">
      <div className="flex min-w-0 items-center">
        <h2
          className="m-0 min-w-0 flex-1 text-label"
          aria-label={monthTitle(month)}
        >
          <Button
            variant="ghost"
            size="compact"
            textEdge={contentEdge ? 'start' : undefined}
            label={todayLabel}
            onClick={() => openDay(today, onToday)}
            className="max-w-full"
          >
            <span className="truncate" aria-live="polite">
              {monthTitle(month, undefined, 'short')}
            </span>
          </Button>
        </h2>
        <Inline align="center" as="div">
          <HeaderSlot targetWidth>
            <IconButton
              size="header"
              variant="ghost"
              label="Previous month"
              glyph={<ChevronLeftIcon />}
              onClick={() => setSelected((date) => addMonths(date, -1))}
            />
          </HeaderSlot>
          <HeaderSlot targetWidth>
            <IconButton
              size="header"
              variant="ghost"
              label="Next month"
              glyph={<ChevronRightIcon />}
              onClick={() => setSelected((date) => addMonths(date, 1))}
            />
          </HeaderSlot>
        </Inline>
      </div>
      <Inset
        role="grid"
        aria-label={monthTitle(month)}
        as="table"
        className="w-full table-fixed border-collapse"
      >
        <thead>
          <tr>
            {weekdayOrder(firstDay).map((weekday) => {
              const names = weekdayNames(weekday);
              return (
                <Inset
                  key={weekday}
                  scope="col"
                  abbr={names.long}
                  padY={1}
                  as="th"
                  className="text-center text-group text-muted"
                >
                  {names.narrow}
                </Inset>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={dayKey(week[0]?.date ?? selected)}>
              {week.map((cell) => {
                const isSelected = sameCalendarDate(cell.date, selected);
                const isToday = sameCalendarDate(cell.date, today);
                const hasNote = cell.inMonth && marked.has(cell.date.day);
                const name = dayName(cell.date);
                return (
                  <td
                    key={dayKey(cell.date)}
                    className="text-center"
                    aria-selected={isSelected}
                  >
                    <button
                      ref={(node) => {
                        const key = dayKey(cell.date);
                        if (node === null) buttons.current.delete(key);
                        else buttons.current.set(key, node);
                      }}
                      type="button"
                      className={calendarDayClassName({
                        selected: isSelected,
                        today: isToday,
                        inMonth: cell.inMonth,
                      })}
                      tabIndex={isSelected ? 0 : -1}
                      aria-label={hasNote ? `${name}, has a note` : name}
                      aria-current={isToday ? 'date' : undefined}
                      onClick={() => openDay(cell.date)}
                      onKeyDown={(event) => {
                        const key = event.key;
                        if (!isCalendarKey(key)) return;
                        event.preventDefault();
                        moveFocus.current = true;
                        const shift = event.shiftKey;
                        setSelected((date) =>
                          dateAfterKey(date, key, firstDay, shift),
                        );
                      }}
                    >
                      {cell.date.day}
                      {hasNote ? (
                        <span
                          className={calendarNoteMarkClassName()}
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </Inset>
    </Stack>
  );
}
