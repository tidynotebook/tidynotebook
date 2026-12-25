import {
  Suspense,
  useCallback,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { dailyNoteDate } from '@tidynotebook/core';
import { LoadingState, Stack } from '@tidynotebook/ui';
import { today } from '../features/daily-notes/account-day.ts';
import {
  DailyTemplateHint,
  SidebarCalendar,
} from '../features/daily-notes/calendar-entry.tsx';
import { useDailyNotes } from '../features/daily-notes/daily-notes-context.ts';
import type { CalendarMonth } from '../lib/calendar-month.ts';
import { daysWithNotes } from '../lib/daily-note.ts';
import { drawerCalendarClassName } from './drawer.ts';
import { useNow } from './now.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

/** The sidebar calendar, with a today that follows the clock past midnight. */
function TodayCalendar({
  zone,
  ...props
}: Omit<ComponentProps<typeof SidebarCalendar>, 'today'> & {
  readonly zone: string | null | undefined;
}): ReactNode {
  useNow(60_000);
  return <SidebarCalendar {...props} today={today(zone)} />;
}

/** The calendar of the daily notes. */
export function SidebarCalendarView({
  frame,
}: {
  readonly frame: ShellFrameModel;
}): ReactNode {
  const daily = useDailyNotes();
  const { notes } = frame.files;
  // The layout of the member names the daily notes. Until the settings arrive
  // no note is the note of a date, so no day is marked.
  const layout =
    daily.settings.status === 'ready' ? daily.settings.settings : null;
  const markedDays = useCallback(
    (month: CalendarMonth): ReadonlySet<number> =>
      layout === null ? new Set() : daysWithNotes(notes, month, layout),
    [notes, layout],
  );
  return (
    <div className={drawerCalendarClassName}>
      <Suspense
        fallback={
          <LoadingState shape="list" rows={3} label="Loading calendar" />
        }
      >
        <Stack gap={2} as="div">
          <TodayCalendar
            zone={frame.session.account?.preferences.tasks?.timeZone}
            openNoteDate={
              frame.openNotePath === null || layout === null
                ? null
                : dailyNoteDate(frame.openNotePath, layout)
            }
            daysWithNotes={markedDays}
            onOpen={(date) => void daily.open(date)}
          />
          <DailyTemplateHint workspaceId={frame.workspaceId} />
        </Stack>
      </Suspense>
      {daily.openProblem === null ? null : (
        <p
          className="ui-sidebar-message text-secondary text-danger"
          role="alert"
        >
          {daily.openProblem}
        </p>
      )}
    </div>
  );
}
