import { useEffect, useMemo, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { parseCalendarDate } from '@tidynotebook/core';
import { useSession } from '../app/session.ts';
import { dayName } from '../lib/calendar-month.ts';
import { displayNoteName } from '../lib/note-name.ts';
import {
  forgetSecondDayNote,
  secondDayNotes,
} from '../lib/second-day-notes.ts';
import { useFiles } from './files-context.ts';
import { RecoveryToastView } from './workspace-recovery-toast-view.tsx';

/**
 * What the person reads after the sync gave a second note of a day another
 * name. When the sync removed an empty one that is open here, the note of the
 * day opens in its place.
 */
export function SecondDayToast({
  workspaceId,
  stored,
}: {
  readonly workspaceId: string;
  /** The record of this device, so a change of it renders again. */
  readonly stored: string;
}): ReactNode {
  const accountId = useSession().account?.accountId ?? '';
  const { notes } = useFiles();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const kept = useMemo(
    () => (stored === '' ? [] : secondDayNotes(accountId, workspaceId)),
    [stored, accountId, workspaceId],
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
    return (
      <RecoveryToastView
        notice={{
          message: `${dayName(date)} already had a note. The words from this device are in “${displayNoteName(path)}”.`,
          ...(isOpen(fileId) ? {} : { note: { workspaceId, fileId } }),
        }}
        dismiss={() => forgetSecondDayNote(accountId, workspaceId, fileId)}
      />
    );
  }
  return null;
}
