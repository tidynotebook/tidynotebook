import { Suspense } from 'react';
import {
  floatingTimeAt,
  formatCalendarDate,
  parseCalendarDate,
} from '@tidynotebook/core';
import { Stack } from '@tidynotebook/ui';
import { SidebarCalendar } from '../daily-notes/calendar-entry.tsx';
import {
  firstDayOfLocale,
  monthOf,
  monthWeeks,
} from '../../lib/calendar-month.ts';

export function TaskCalendar({
  now,
  zone,
  date,
  change,
}: {
  now: number;
  zone: string;
  date: string;
  change: (date: string) => void;
}) {
  const today = parseCalendarDate(floatingTimeAt(now, zone).date);
  const selected = parseCalendarDate(date);
  if (!today) return null;
  const weeks = monthWeeks(
    monthOf(selected ?? today),
    firstDayOfLocale(navigator.language),
  );
  return (
    <Suspense
      fallback={
        <Stack gap={1} role="status" aria-busy="true">
          <span className="sr-only">Loading calendar</span>
          <div
            aria-hidden="true"
            className="flex items-center h-compact-control coarse:h-touch-target"
          >
            <div className="h-4 w-16 rounded-md bg-hover" />
          </div>
          <div aria-hidden="true" className="motion-safe:animate-pulse">
            <div className="h-6" />
            {weeks.map((week) => (
              <div
                key={formatCalendarDate(week[0]?.date ?? today)}
                className="grid grid-cols-7 items-center justify-items-center h-compact-control coarse:h-touch-target"
              >
                {week.map(({ date }) => (
                  <span
                    key={formatCalendarDate(date)}
                    className="size-4 rounded-md bg-hover"
                  />
                ))}
              </div>
            ))}
          </div>
        </Stack>
      }
    >
      <SidebarCalendar
        contentEdge
        today={today}
        todayLabel="Choose today"
        openNoteDate={selected}
        daysWithNotes={() => new Set()}
        onOpen={(day) => change(formatCalendarDate(day))}
      />
    </Suspense>
  );
}
