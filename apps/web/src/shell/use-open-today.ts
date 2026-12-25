import type { Role } from '@tidynotebook/core';
import { useSession } from '../app/session.ts';
import { today } from '../features/daily-notes/account-day.ts';
import { useDailyNotes } from '../features/daily-notes/daily-notes-context.ts';
import type { useSidebar } from './use-sidebar.ts';

/** The command that opens the note of today. */
export function useOpenToday(
  sidebar: Pick<ReturnType<typeof useSidebar>, 'chooseView' | 'show'>,
  role: Role | undefined,
): () => void {
  const daily = useDailyNotes();
  const zone = useSession().account?.preferences.tasks?.timeZone;
  return () =>
    void daily.open(today(zone)).then((opened) => {
      if (opened || role !== 'viewer') return;
      // The calendar says why no note opened.
      sidebar.chooseView('calendar');
      sidebar.show();
    });
}
