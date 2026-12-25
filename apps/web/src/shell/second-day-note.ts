import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { parseCalendarDate } from '@tidynotebook/core';
import { useSession } from '../app/session.ts';
import { dayName } from '../lib/calendar-month.ts';
import { displayNoteName } from '../lib/note-name.ts';
import {
  forgetSecondDayNote,
  onSecondDayNotes,
  secondDayNotes,
} from '../lib/second-day-notes.ts';
import type { WorkspaceRecoveryNotice } from '../lib/workspace-recovery.ts';
import { useFiles } from './files-context.ts';

export type SecondDayNote = {
  readonly notice: WorkspaceRecoveryNotice;
  readonly dismiss: () => void;
};

/**
 * What the person reads after the sync gave a second note of a day another
 * name. When the sync removed an empty one that is open here, the note of the
 * day opens in its place.
 */
export function useSecondDayNote(workspaceId: string): SecondDayNote | null {
  const accountId = useSession().account?.accountId ?? '';
  const { notes } = useFiles();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const read = useCallback(
    () => JSON.stringify(secondDayNotes(accountId, workspaceId)),
    [accountId, workspaceId],
  );
  const state = useSyncExternalStore(onSecondDayNotes, read);
  const kept = useMemo(
    () => (state === '[]' ? [] : secondDayNotes(accountId, workspaceId)),
    [state, accountId, workspaceId],
  );
  const addressOf = (fileId: string) => `/w/${workspaceId}/notes/${fileId}`;
  const isOpen = (fileId: string) => pathname === addressOf(fileId);

  const gone = kept.find((note) => note.isGone && isOpen(note.fileId));
  const first = gone === undefined ? null : addressOf(gone.firstId);
  useEffect(() => {
    if (first !== null) void navigate(first, { replace: true });
  }, [first, navigate]);

  for (const { fileId, day, isGone } of kept) {
    const path = notes.find((note) => note.fileId === fileId)?.path;
    const date = parseCalendarDate(day);
    if (isGone || path === undefined || date === null) continue;
    return {
      notice: {
        message: `${dayName(date)} already had a note. The words from this device are in “${displayNoteName(path)}”.`,
        ...(isOpen(fileId) ? {} : { note: { workspaceId, fileId } }),
      },
      dismiss: () => forgetSecondDayNote(accountId, workspaceId, fileId),
    };
  }
  return null;
}
