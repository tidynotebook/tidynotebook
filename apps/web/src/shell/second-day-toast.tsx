import { useMemo, type ReactNode } from 'react';
import { useLocation } from 'react-router';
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

/** What the person reads after a second note of a day got another name. */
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
  const kept = useMemo(
    () => (stored === '' ? [] : secondDayNotes(accountId, workspaceId)),
    [stored, accountId, workspaceId],
  );
  const isOpen = (fileId: string) =>
    pathname === `/w/${workspaceId}/notes/${fileId}`;

  for (const { fileId, day } of kept) {
    const path = notes.find((note) => note.fileId === fileId)?.path;
    const date = parseCalendarDate(day);
    if (path === undefined || date === null) continue;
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
