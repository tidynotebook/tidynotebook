import { useRef } from 'react';
import { holdNoteTyping } from '../../lib/note-typing.ts';
import { today, useAccountZone } from './account-day.ts';
import { useDailyNotes } from './daily-notes-context.ts';

/** The command that opens the note of today. It keeps the first keys for it. */
export function useOpenToday(
  accountId: string | null,
  workspaceId: string,
): () => void {
  const { open } = useDailyNotes();
  const zone = useAccountZone();
  const owner = useRef(null);
  return () => {
    const typing = holdNoteTyping({
      accountId,
      workspaceId,
      owner,
      isNew: false,
    });
    if (typing === null) return;
    void typing
      .ready()
      .then(() => open(today(zone), typing.opens))
      .catch(() => false)
      .then((opened) => {
        if (!opened) typing.failed("Today's note did not open.");
      });
  };
}
