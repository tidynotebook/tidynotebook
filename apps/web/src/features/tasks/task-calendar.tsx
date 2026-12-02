import { Suspense } from 'react';
import {
  floatingTimeAt,
  formatCalendarDate,
  parseCalendarDate,
} from '@notesapp/core';
import { LoadingState } from '@notesapp/ui';
import { SidebarCalendar } from '../daily-notes/calendar-entry.tsx';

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
  return today ? (
    <Suspense fallback={<LoadingState label="Loading calendar" />}>
      <SidebarCalendar
        contentEdge
        today={today}
        todayLabel="Choose today"
        openNoteDate={parseCalendarDate(date)}
        daysWithNotes={() => new Set()}
        onOpen={(day) => change(formatCalendarDate(day))}
      />
    </Suspense>
  ) : null;
}
