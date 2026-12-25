import { holdNoteTyping } from '../../lib/note-typing.ts';
import { today, useAccountZone } from './account-day.ts';
import { useDailyNotes } from './daily-notes-context.ts';

/** The command that opens the note of today. It keeps the first keys for it. */
export function useOpenToday(accountId: string | null): () => void {
  const { open } = useDailyNotes();
  const zone = useAccountZone();
  return () => {
    const typing = holdNoteTyping(accountId);
    void typing
      .ready()
      .then(() => open(today(zone), typing.opens))
      .then((opened) => {
        if (!opened) typing.failed("Today's note did not open.");
      });
  };
}
